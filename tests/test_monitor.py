import unittest
from unittest.mock import Mock, patch
from urllib.error import HTTPError
import monitor


class MonitorTests(unittest.TestCase):
    @patch("monitor.socket.getaddrinfo", return_value=[(0,0,0,"",("1.1.1.1",443))])
    def test_closure(self, dns):
        row = {"url":"https://shop.example.org/이벤트", "id":"test"}
        for result, expected in [
            ("<h1>종료된 이벤트입니다.</h1>", True),
            ("<title>세일</title><aside>종료된 이벤트</aside>", False),
            (TimeoutError(), False),
            *[(HTTPError("", code, "", None, None), code in (404,410)) for code in (404,410,403,429,500)]
        ]:
            download = Mock(side_effect=[result])
            close = Mock(return_value=True)
            monitor.check([row,row],download,close)
            self.assertEqual(close.called, expected)
            download.assert_called_once_with("https://shop.example.org/%EC%9D%B4%EB%B2%A4%ED%8A%B8")

    def test_private(self):
        with self.assertRaises(ValueError):
            monitor.public_url("https://127.0.0.1/")
