import fcntl
import os
import pty
import select
import signal
import struct
import sys
import termios

columns, rows = int(sys.argv[1]), int(sys.argv[2])
pid, master = pty.fork()
if pid == 0:
    fcntl.ioctl(1, termios.TIOCSWINSZ, struct.pack('HHHH', rows, columns, 0, 0))
    os.environ['TERM'] = 'xterm-256color'
    os.environ['FORCE_COLOR'] = '1'
    os.execvp(sys.argv[3], sys.argv[3:])

mask = termios.ICANON | termios.ECHO | termios.ISIG
original_mode = termios.tcgetattr(master)[3] & mask
status = None
readers = [master, 0]

def terminate(_signal, _frame):
    raise SystemExit(1)

signal.signal(signal.SIGTERM, terminate)
try:
    while status is None:
        readable, _, _ = select.select(readers, [], [], 0.05)
        for source in readable:
            try:
                data = os.read(source, 65536)
            except OSError:
                data = b''
            if not data:
                readers.remove(source)
                if source == 0:
                    os.kill(pid, signal.SIGTERM)
                continue
            if source == master:
                os.write(1, data)
            else:
                os.write(master, data)
        ended, result = os.waitpid(pid, os.WNOHANG)
        if ended:
            status = result
    restored = termios.tcgetattr(master)[3] & mask
    if restored != original_mode:
        print('PTY input mode was not restored', file=sys.stderr)
        sys.exit(1)
finally:
    if status is None:
        os.kill(pid, signal.SIGKILL)
        os.waitpid(pid, 0)
    os.close(master)
sys.exit(os.waitstatus_to_exitcode(status))
