import os, sys, time, threading
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parent/'lib'))
from yt_dlp import main
from yt_dlp.downloader.http import HttpFD
from yt_dlp.utils import DownloadError

def keep_partial(self):
    raise DownloadError('This server refused resume. Partial file kept. Cancel to start over.')

HttpFD.report_unable_to_resume = keep_partial

# One clock for all HTTP fragments in this job. Changing the rate wakes sleepers
# without interrupting the response or reopening the file.
if 'RC_RATE' in os.environ:
    lock=threading.Condition()
    local=threading.local()
    rate=int(os.environ['RC_RATE'])*1024
    deadline=0.0
    generation=0
    def listen():
        global rate,deadline,generation
        # Avoid holding Python's buffered stdin lock during process shutdown.
        with os.fdopen(os.dup(0),'rb',buffering=0) as pipe:
            receive(pipe)
    def receive(pipe):
        global rate,deadline,generation
        for line in iter(pipe.readline,b''):
            if not line.strip().isdigit():
                continue
            with lock:
                rate=int(line)*1024
                deadline=0.0
                generation+=1
                lock.notify_all()
    def pace(self,start,now,count):
        global deadline
        previous=local.count if getattr(local,'start',None)==start else 0
        local.start,local.count=start,count
        if not rate:return
        with lock:
            if not rate:return
            epoch=generation
            deadline=max(deadline,time.monotonic()-0.02)+max(0,count-previous)/rate
            end=deadline
            while generation==epoch:
                remaining=end-time.monotonic()
                if remaining<=0:break
                lock.wait(remaining)
    original=HttpFD.best_block_size
    def block(elapsed,size):
        return min(original(elapsed,size),max(1024,rate//8) if rate else 131072)
    HttpFD.best_block_size=staticmethod(block)
    HttpFD.slow_down=pace
    threading.Thread(target=listen,daemon=True).start()
main()
