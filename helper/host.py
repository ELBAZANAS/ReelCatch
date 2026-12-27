import sys, os, json, struct, threading, subprocess, re, shutil
from pathlib import Path
from urllib.parse import urlsplit

base = Path(__file__).resolve().parent
folder = Path.home() / 'Downloads' / 'ReelCatch'
origin = 'chrome-extension://' + (base/'id.txt').read_text().strip() + '/'

def send(**msg):
    data = json.dumps(msg).encode()
    sys.stdout.buffer.write(struct.pack('<I',len(data))+data)
    sys.stdout.buffer.flush()

def read():
    b = sys.stdin.buffer
    n = struct.unpack('<I', b.read(4))[0]
    if n > 65536:
        raise ValueError('Request too long')
    return json.loads(b.read(n))

def valid(url):
    p = urlsplit(url)
    if p.scheme not in ('https','http') or not p.hostname or p.username is not None or re.search(r'[\x00-\x20\\]',url):
        raise ValueError('Please use a standard web video URL.')
    return url

def run():
    if sys.argv[1] != origin:
        return
    m = read()
    if m.get('action') == 'check':
        return send(present=[i for i,f in enumerate(m['files']) if f and Path(f).name==f and (folder/f).is_file()])
    if m.get('action') == 'show':
        path = folder / Path(m['file']).name
        if path.is_file() and path.resolve().parent == folder.resolve():
            subprocess.Popen(['explorer.exe','/select,',str(path)],stdin=subprocess.DEVNULL,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
        else:
            os.startfile(folder)
        return send(done=True)
    if m.get('action') == 'open':
        folder.mkdir(parents=True,exist_ok=True)
        os.startfile(folder)
        return send(done=True)
    if m.get('action') == 'ping':
        return send(ready=True)
    token=m.get('id','')
    if not re.fullmatch(r'[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}',token):
        raise ValueError('Invalid download identifier')
    stage=folder/'.partial'/token
    if stage.resolve()!=folder.resolve()/'.partial'/token:
        raise ValueError('Unexpected staging path')
    if m.get('action')=='discard':
        if stage.exists():
            shutil.rmtree(stage)
        return send(done=True)
    url = valid(m['url'])
    stage.mkdir(parents=True,exist_ok=True)
    q = m.get('quality','best')
    out=m.get('format','mp3' if q=='audio' else 'original')
    if out not in ('original','mp4','mkv','mp3','m4a','wav'):
        raise ValueError('Unknown output format')
    audio=out in ('mp3','m4a','wav')
    small=bool(m.get('small')) and out in ('mp4','mkv')
    if small and q not in ('480','360'):q='720'
    limit = '[height<=?'+q+']' if q in ('2160','1440','1080','720','480','360') else ''
    fmt = 'ba/b' if audio else f'bv*{limit}+ba/b{limit}/bv{limit}'
    if limit and out in ('mp4','mkv'):fmt+='/wv+ba/w'
    reel = re.fullmatch(r'https://www\.instagram\.com/reel/[\w-]+/',url)
    if reel and q=='best' and not audio:
        fmt = 'b[ext=mp4]/bv+ba/b'
    folder.mkdir(parents=True,exist_ok=True)
    cmd = [sys.executable,'-I','-B',str(base/'run.py'),'--ignore-config','--no-plugin-dirs',
           '--no-playlist','--max-downloads','1','--no-overwrites','--windows-filenames',
           '--no-cache-dir','--no-colors','--newline','--progress','--progress-delta','0.6',
           '--socket-timeout','15','--retries','0','--fragment-retries','0','--extractor-retries','0',
           '--continue','--abort-on-unavailable-fragments','--hls-prefer-native',
           '--match-filters','!is_live','--encoding','utf-8','--ffmpeg-location',str(base/'ffmpeg.exe'),
           '-P',str(stage),'-o','media.%(ext)s','-f',fmt,
           '--print','before_dl:RCTITLE%(title).80s',
           '--print','after_move:RCFILE%(filepath)s','--no-simulate',
           '--progress-template','download:RCPCT%(progress._percent_str)s %(progress._speed_str)s ETA %(progress._eta_str)s']
    rate=max(0,int(m.get('rate',0)))
    cmd += ['-N','4']
    if out=='mp4':
        cmd += ['-S','res,vcodec:h264,acodec:aac']
    if shutil.which('node'):
        cmd += ['--js-runtimes','node:'+shutil.which('node')]
    if m.get('ref'):
        r = urlsplit(valid(m['ref']))
        cmd += ['--referer',f'{r.scheme}://{r.netloc}/']
    if m.get('subs'):
        cmd += ['--write-subs','--sub-langs','en.*,zh.*,ja.*']
    send(status='Opening Reel…' if reel else 'Finding formats…')
    p = subprocess.Popen(cmd+['--',url],stdout=subprocess.PIPE,stderr=subprocess.STDOUT,
                         stdin=subprocess.PIPE,env={**os.environ,'RC_RATE':str(rate)},creationflags=subprocess.CREATE_NO_WINDOW)
    stopped=threading.Event()
    def watch():
        try:
            while True:
                control=read()
                if control.get('action')!='rate':break
                if p.stdin and p.poll() is None:
                    try:
                        p.stdin.write((str(max(0,int(control['rate'])))+'\n').encode())
                        p.stdin.flush()
                    except OSError:
                        pass
        except Exception:
            pass
        stopped.set()
        child=p
        if child.poll() is None:
            subprocess.run(['taskkill.exe','/PID',str(child.pid),'/T','/F'],capture_output=True)
    threading.Thread(target=watch,daemon=True).start()
    file = err = title = ''
    for line in p.stdout:
        s = line.decode('utf8','replace').strip()
        if s.startswith('RCPCT'):
            send(phase='transfer',status=s[5:].strip())
        elif s.startswith('RCTITLE'):
            title=s[7:]
            send(status='Connecting to the video server…')
        elif s.startswith('RCFILE'):
            file = Path(s[6:]).name
        elif s.startswith('[Instagram]') and 'Downloading webpage' in s:
            send(status='Getting video and sound…')
        elif s.startswith('[Merger]'):
            send(phase='processing',status='Joining video and audio…')
        elif 'ERROR:' in s:
            err = re.sub(r'https?://\S+', 'this link', s.split('ERROR:')[-1]).strip()[:200]
    p.wait()
    resize=False
    if not stopped.is_set() and file and (stage/file).is_file() and limit and out in ('mp4','mkv'):
        probe=subprocess.run([str(base/'ffmpeg.exe'),'-nostdin','-hide_banner','-i',str(stage/file)],capture_output=True,creationflags=subprocess.CREATE_NO_WINDOW)
        size=re.search(rb'Video: [^\r\n]*? (\d{2,5})x(\d{2,5})\b',probe.stderr)
        resize=bool(size and min(int(size[1]),int(size[2]))>int(q))
    if not stopped.is_set() and file and (stage/file).is_file() and out!='original' and (small or resize or audio or Path(file).suffix.lower()!='.'+out):
        send(phase='processing',status='Preparing '+out.upper()+'…')
        target='converted.'+out
        options={'mp3':['-vn','-c:a','libmp3lame','-b:a','192k'],
                 'm4a':['-vn','-c:a','aac','-b:a','192k'],
                 'wav':['-vn','-c:a','pcm_s16le']}
        attempts=[options[out]] if audio else [['-c','copy'],['-c:v','libx264','-threads','2','-preset','veryfast','-crf','20','-c:a','aac']]
        if small or resize:
            scale=f"scale=w='if(gte(iw,ih),-2,min(iw,{q}))':h='if(gte(iw,ih),min(ih,{q}),-2)'"
            attempts=[['-vf',scale,'-c:v','libx264','-threads','2','-preset','veryfast','-crf','26' if small else '22','-c:a','aac','-b:a','128k']]
        for args in attempts:
            if stopped.is_set():break
            p=subprocess.Popen([str(base/'ffmpeg.exe'),'-nostdin','-loglevel','error','-y','-i',str(stage/file),
                                *args,str(stage/target)],stdin=subprocess.DEVNULL,stdout=subprocess.DEVNULL,
                                stderr=subprocess.DEVNULL,creationflags=subprocess.CREATE_NO_WINDOW)
            if stopped.is_set() and p.poll() is None:p.kill()
            if p.wait()==0:
                if not (small and not resize and Path(file).suffix.lower()=='.'+out and (stage/target).stat().st_size>=(stage/file).stat().st_size):
                    file=target
                break
        else:
            if not stopped.is_set():
                return send(error='Cannot convert to '+out.upper()+'. Check the source tracks or choose Original.')
    if stopped.is_set():
        send(stopped=True)
    elif file and (stage/file).is_file():
        name=re.sub(r'[<>:"/\\|?*\x00-\x1f%]', '_',m.get('episode') or (m.get('title') if m.get('ref') else '') or title or m.get('title') or 'Video')[:82].strip(' .')
        if reel:
            name+=' ['+url.split('/')[-2]+']'
        if not name or re.match(r'(?i)^(con|prn|aux|nul|com\d|lpt\d)(\.|$)',name):
            name='Video '+name
        for i in range(10000):
            stem=name+(f' ({i})' if i else '')
            final=folder/(stem+Path(file).suffix)
            try:
                (stage/file).rename(final)
                break
            except FileExistsError:
                continue
        else:
            raise ValueError('Too many files with this name')
        for sub in stage.glob('media.*'):
            if sub.suffix in ('.vtt','.srt','.ass','.ttml','.srv3','.json3'):
                dest=folder/(stem+sub.name[5:])
                if not dest.exists():
                    sub.rename(dest)
        shutil.rmtree(stage,ignore_errors=True)
        send(done=True,status=final.name)
    else:
        if 'sign in' in err.lower() and 'youtube' in err.lower():
            err='YouTube asked the downloader to sign in. Try Resume later, or refresh the video tab and use Record playback.'
        elif re.search(r'timed? out|connection|bytes read|unreachable|resolve host|network is down',err,re.I):
            err='Connection interrupted. Check your network and choose Resume. Partial data is kept.'
        elif re.search(r'unsupported url|no video formats|no video could be found',err,re.I):
            err='No downloadable video found. Play the video first, then reopen ReelCatch or try Record playback.'
        elif re.search(r'HTTP Error 40[13]',err,re.I):
            err='The site denied this link. Refresh the page and try the current video link.'
        send(error=err or 'No matching format. Try Best or a public video link.')

if __name__=='__main__':
    try:
        run()
    except Exception as e:
        send(error=str(e)[:180])
    os._exit(0)

