import {useEffect, useRef, useState, type ReactNode} from 'react';
import {createPortal} from 'react-dom';
import {Camera, LoaderCircle, Maximize2, RefreshCw, X} from 'lucide-react';
import type {Photo} from './api';

function PhotoViewer({photo, close}: {photo: Photo; close: () => void}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [loaded, setLoaded] = useState(false), [failed, setFailed] = useState(false), [retry, setRetry] = useState(0);
  const largest = [...photo.variants].sort((a, b) => b.width - a.width)[0];
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const overflow = document.body.style.overflow;
    const element = dialog.current!;
    document.body.style.overflow = 'hidden';
    element.showModal();
    return () => {
      element.close();
      document.body.style.overflow = overflow;
      if (previous?.isConnected) previous.focus({preventScroll: true});
    };
  }, []);
  return createPortal(<dialog ref={dialog} className="photo-viewer" aria-label="Ảnh phóng to"
    onCancel={event => {event.preventDefault(); close();}}
    onClick={event => {if (event.target === event.currentTarget) close();}}
    onKeyDown={event => {
      if (event.key !== 'Tab') return;
      const buttons = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('button')];
      const first = buttons[0], last = buttons[buttons.length - 1];
      if (event.shiftKey && document.activeElement === first) {event.preventDefault(); last.focus();}
      else if (!event.shiftKey && document.activeElement === last) {event.preventDefault(); first.focus();}
    }}>
    <button type="button" className="photo-viewer-close" aria-label="Đóng ảnh phóng to" onClick={close} autoFocus><X size={24}/></button>
    <div className="photo-viewer-stage">
      {!loaded && !failed && largest && <div className="photo-viewer-status" role="status"><LoaderCircle className="spin" size={28}/><span>Đang tải ảnh…</span></div>}
      {failed || !largest ? <div className="photo-viewer-status" role="alert"><Camera size={32}/><span>Chưa tải được ảnh</span>
        {largest && <button type="button" onClick={() => {setLoaded(false); setFailed(false); setRetry(value => value + 1);}}><RefreshCw size={18}/> Thử lại</button>}
      </div> : <img key={retry} src={largest.url + (retry ? `${largest.url.includes('?') ? '&' : '?'}retry=${retry}` : '')}
        alt={photo.alt} width={photo.width} height={photo.height} decoding="async"
        style={{visibility: loaded ? 'visible' : 'hidden'}} onLoad={() => setLoaded(true)} onError={() => setFailed(true)}/>}
    </div>
  </dialog>, document.body);
}

export function ZoomablePhoto({photo, children}: {photo: Photo; children: ReactNode}) {
  const [open, setOpen] = useState(false);
  return <div className="zoomable-photo">
    {children}
    <button type="button" className="photo-zoom-button" aria-label="Phóng to ảnh" title="Phóng to ảnh" onClick={() => setOpen(true)}><Maximize2 size={20}/></button>
    {open && <PhotoViewer photo={photo} close={() => setOpen(false)}/>}
  </div>;
}
