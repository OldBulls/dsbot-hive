"""由已独占目标根的宿主调用，仅向本轮受管子进程传递返回的描述符。"""
import socket
import subprocess
from contextlib import contextmanager

@contextmanager
def directory_channel(root, executable):
    parent, child = socket.socketpair()
    with parent, child:
        process = subprocess.Popen([str(executable)], cwd=root, stdin=child, stdout=child,
                                   env={}, close_fds=True)
        child.close()
        try:
            yield parent.fileno()
        finally:
            parent.close()
            try:
                process.wait(timeout=5)
            except subprocess.TimeoutExpired:
                process.kill()
                process.wait()
                raise
