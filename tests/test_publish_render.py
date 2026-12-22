import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import Mock

from scripts.publish_render import CONTENT_TYPES, identifier, publish, storage_mode


JOB = "vid-demo-1-123"
BASE = "https://media.example.com"


class PublishRenderTests(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.directory = Path(temporary.name)
        self.client = Mock()
        for ext in CONTENT_TYPES:
            (self.directory / f"{JOB}.{ext}").write_text(
                json.dumps({"job_id": JOB, "site_id": "demo", "transcript": "words"})
            )

    def run_upload(self, success=True):
        publish(self.client, "example", BASE, JOB, "demo", success, self.directory)

    def receipt(self):
        self.client.put_object.assert_called_once()
        fields = self.client.put_object.call_args.kwargs
        self.assertEqual(fields["Key"], f"jobs/{JOB}.json")
        return json.loads(fields["Body"])

    def test_storage_mode(self):
        self.assertEqual(storage_mode({}, JOB, "demo", ""), "release")
        self.assertEqual(storage_mode({}, JOB, "demo", BASE), "r2")
        with self.assertRaises(ValueError):
            storage_mode({"storage_mode": "r2"}, JOB, "demo", "")
        with self.assertRaises(ValueError):
            identifier("../file")

    def test_complete_receipt_last(self):
        self.run_upload()
        self.assertEqual([c[0] for c in self.client.mock_calls], ["upload_file"] * 5 + ["put_object"])
        data = self.receipt()
        self.assertEqual(data["status"], "completed")
        self.assertEqual(data["job_id"], JOB)
        self.assertEqual(data["aio_pack"]["transcript"], "words")
        for ext, field in (("mp4", "video_url"), ("vtt", "caption_vtt_url"), ("srt", "caption_srt_url"), ("jpg", "thumbnail_url")):
            self.assertEqual(data[field], f"{BASE}/videos/demo/{JOB}.{ext}")
        self.assertEqual({c.args[2] for c in self.client.upload_file.call_args_list},
                         {f"videos/demo/{JOB}.{ext}" for ext in CONTENT_TYPES})

    def test_failed_render(self):
        self.run_upload(False)
        self.client.upload_file.assert_not_called()
        self.assertEqual(self.receipt()["status"], "failed")

    def test_missing_subtitles(self):
        (self.directory / f"{JOB}.vtt").unlink()
        with self.assertRaises(ValueError):
            self.run_upload()
        self.client.upload_file.assert_not_called()
        self.assertEqual(self.receipt()["status"], "failed")

    def test_partial_upload(self):
        self.client.upload_file.side_effect = [None, RuntimeError("private")]
        with self.assertRaises(RuntimeError):
            self.run_upload()
        self.assertEqual(self.receipt()["status"], "failed")
        self.assertNotIn("private", self.receipt()["error"])

    def test_uncertain_receipt_write_does_not_overwrite_success(self):
        self.client.put_object.side_effect = TimeoutError()
        with self.assertRaises(TimeoutError):
            self.run_upload()
        self.assertEqual(self.receipt()["status"], "completed")
