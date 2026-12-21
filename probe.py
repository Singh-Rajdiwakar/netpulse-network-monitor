"""One echo to a configured address, using a Linux datagram ping socket."""

import secrets
import socket
import struct
import time


def echo(ip):
    # The kernel supplies the datagram identifier and checksum.
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM, socket.IPPROTO_ICMP) as sock:
        sock.connect((ip, 0))
        token = secrets.token_bytes(16)
        sock.settimeout(2)
        start = time.monotonic()
        try:
            sock.send(struct.pack("!BBHHH", 8, 0, 0, 0, 1) + token)
            reply = sock.recv(128)
        except (TimeoutError, ConnectionRefusedError):
            return "TIMEOUT"
        if reply[0] != 0 or reply[8:] != token or time.monotonic() - start > 2.5:
            return "TIMEOUT"
        return "UP"
