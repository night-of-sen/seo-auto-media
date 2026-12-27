import asyncio
import unittest
from pathlib import Path
from unittest.mock import AsyncMock, Mock, patch

from scripts import tts_with_timings as tts


class NarrationTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.edge = AsyncMock()
        self.backup = Mock(return_value=(1.5, []))
        self.enterContext(patch.object(tts, "_synth_edge_once", self.edge))
        self.enterContext(patch.object(tts, "_synth_gtts_fallback", self.backup))
        self.enterContext(patch.object(asyncio, "sleep", AsyncMock()))
        self.budget = tts.NarrationBudget()

    async def scene(self):
        return await tts.synth_scene("Test.", "zh-CN-YunxiNeural", "+5%", Path("unused"), self.budget)

    async def test_outage_has_one_budget_across_all_scenes(self):
        self.edge.side_effect = TimeoutError()
        for _ in range(6):
            self.assertEqual((await self.scene())[-1], "gtts-fallback")
        self.assertEqual(self.edge.await_count, 4)
        self.assertEqual(self.backup.call_count, 6)
        self.assertTrue(all(call.args[1].startswith("zh-") for call in self.edge.await_args_list))
        self.assertTrue(all(call.args[1].startswith("zh-") for call in self.backup.call_args_list))
        self.assertEqual(tts.NarrationBudget().edge_failures_left, 4)

    async def test_recovery_and_success_do_not_exhaust_budget(self):
        self.edge.side_effect = [TimeoutError(), *[(2.0, [])] * 8]
        for _ in range(8):
            self.assertEqual((await self.scene())[-1], "zh-CN-YunxiNeural")
        self.assertEqual(self.budget.edge_failures_left, 3)
        self.backup.assert_not_called()

    async def test_failed_backup_never_returns_fake_success(self):
        self.edge.side_effect = TimeoutError()
        self.backup.side_effect = RuntimeError("outage")
        with self.assertRaisesRegex(RuntimeError, "Narration unavailable"):
            await self.scene()
        self.assertFalse(self.budget.use_fallback)

    async def test_cancellation_does_not_start_a_new_request(self):
        self.edge.side_effect = asyncio.CancelledError()
        with self.assertRaises(asyncio.CancelledError):
            await self.scene()
        self.assertEqual(self.edge.await_count, 1)
        self.backup.assert_not_called()
