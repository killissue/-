import io
import sys
import unittest
import wave
from pathlib import Path
from types import SimpleNamespace

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "integrations/piper"))
import pauses


class PausesTest(unittest.TestCase):
    def test_spoken_clauses(self):
        self.assertEqual(pauses.phrases('第一句，继续。”\n\n最后，不留尾停。'),
                         [['第一句，', 340], ['继续。”', 570], ['最后，', 340], ['不留尾停。', 0]])

    def test_numbers_and_delimiter_clusters(self):
        self.assertEqual(pauses.phrases('1,234.5，上午10:30？！\n下一句'),
                         [['1,234.5，', 340], ['上午10:30？！', 570], ['下一句', 0]])

    def test_punctuation_only(self):
        self.assertEqual(pauses.phrases('，。。？'), [])

    def test_audio_exact_gaps_independent_of_speed(self):
        for rate in (22050, 24000):
            raw = (1100).to_bytes(2, 'little', signed=True) * 800
            trimmed = pauses.trim_edge_silence(raw, rate)
            chunk = SimpleNamespace(sample_rate=rate, sample_width=2, sample_channels=1, audio_int16_bytes=raw)
            def synthesize(*a, **k):
                return [chunk]
            voice = SimpleNamespace(config=SimpleNamespace(sample_rate=rate), synthesize=synthesize)
            for speed in (0.75, 1, 1.5):
                buffer = io.BytesIO()
                with wave.open(buffer, 'wb') as output:
                    pauses.synthesize_with_pauses(voice, '第一，第二。第三', SimpleNamespace(length_scale=1/speed), output)
                with wave.open(io.BytesIO(buffer.getvalue()), 'rb') as w:
                    result = w.readframes(w.getnframes())
                self.assertEqual(result, trimmed + bytes(2*round(rate*.340)) + trimmed + bytes(2*round(rate*.570)) + trimmed)

if __name__ == '__main__':
    unittest.main()
