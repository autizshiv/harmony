"""
Harmony data logger (laptop side) for sketch 11_Data_Logger.

Saves every CSV row from the watch into a file, and lets you type labels
(rest / walk / stress / fall ...) while it records.

Setup (once):   pip install pyserial
Run:            python harmony_logger.py COM5            (Windows)
                python harmony_logger.py /dev/ttyACM0    (Linux / Mac)
Close the Arduino Serial Monitor first: only one program can use the port.

While it runs, type a label and press Enter. Type "pause" / "go" to stop or
resume rows, and "quit" to finish. The file is named like
harmony_2026-12-04_17-30-00.csv in the folder you ran it from.
"""
import sys
import threading
import time
from datetime import datetime

import serial  # from the "pyserial" package

if len(sys.argv) < 2:
    print(__doc__)
    sys.exit(1)

port = sys.argv[1]
ser = serial.Serial(port, 115200, timeout=1)
filename = datetime.now().strftime("harmony_%Y-%m-%d_%H-%M-%S.csv")
stop = threading.Event()
rows = 0


def reader():
    global rows
    header_written = False
    with open(filename, "w", newline="") as f:
        while not stop.is_set():
            line = ser.readline().decode("utf-8", errors="ignore").strip()
            if not line:
                continue
            if line.startswith("#"):          # messages from the watch
                print(line)
                continue
            if line.startswith("t_ms"):       # header row
                if not header_written:
                    f.write(line + "\n")
                    header_written = True
                continue
            if not header_written:            # started mid-stream: add the header ourselves
                f.write("t_ms,label,ir,red,hr,ibi_ms,gsr,fsr,ax,ay,az,gx,gy,gz,acc_g\n")
                header_written = True
            f.write(line + "\n")
            rows += 1
            if rows % 250 == 0:               # every ~10 s
                f.flush()
                print(f"  {rows} rows saved")


t = threading.Thread(target=reader, daemon=True)
t.start()
print(f"Recording to {filename}. Type a label and press Enter (quit to finish).")
try:
    while True:
        cmd = input().strip()
        if cmd == "quit":
            break
        if cmd:
            ser.write((cmd + "\n").encode())
except (KeyboardInterrupt, EOFError):
    pass
stop.set()
time.sleep(1.5)
ser.close()
print(f"Done: {rows} rows in {filename}")
