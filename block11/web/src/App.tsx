import {createContext, useCallback, useContext, useEffect, useRef, useState, type FormEvent, type ReactNode} from 'react';
import {Link, NavLink, Navigate, Outlet, Route, Routes, useLocation, useNavigate, useSearchParams, type Location} from 'react-router-dom';
import {ArrowLeft, ArrowUpRight, Camera, Check, CheckCircle2, ChevronLeft, ChevronRight, CircleUserRound, Grid2X2, Home, ImagePlus, Images, LoaderCircle, LogOut, MoreHorizontal, Pencil, Plus, RefreshCw, Trash2, UploadCloud, X} from 'lucide-react';
import {ZoomablePhoto} from './PhotoViewer';
import {api, ApiError, setCsrf, upload, type Listing, type Photo, type UploadResult, type User} from './api';

type Session = {user: User | null; csrfToken: string};
type AuthState = {user: User | null; loading: boolean; error: string; refresh: () => Promise<void>; accept: (value: Session) => void};
const Auth = createContext<AuthState>(null!);
const Notice = createContext<(message: string) => void>(() => {});
const messageOf = (e: unknown) => e instanceof Error ? e.message : 'Đã có lỗi xảy ra. Vui lòng thử lại.';
function initials(name: string) {return name.trim().split(/\s+/).slice(-2).map(part => part[0]).join('').toUpperCase();}
function Avatar({name, large = false}: {name: string; large?: boolean}) {
  const colors = ['#e6edf5','#eee8f4','#e2eee6','#f4e9df'];
  return <span className={`avatar ${large ? 'avatar-large' : ''}`} style={{background: colors[[...name].reduce((n,c) => n+c.charCodeAt(0),0) % colors.length]}} aria-hidden="true">{initials(name)}</span>;
}
function Brand() {return <Link className="brand" to="/" aria-label="Luma — Trang chủ"><span className="brand-symbol">l<span/></span><span>luma<span className="brand-period">.</span></span></Link>;}
function AuthProvider({children}: {children: ReactNode}) {
  const [user, setUser] = useState<User | null>(null), [loading, setLoading] = useState(true), [error, setError] = useState('');
  const accept = useCallback((value: Session) => {setCsrf(value.csrfToken); setUser(value.user); setError('');}, []);
  const refresh = useCallback(async () => {
    setLoading(true);
    try {accept(await api<Session>('/auth/session'));} catch (e) {setError(messageOf(e));} finally {setLoading(false);}
  }, [accept]);
  useEffect(() => {void refresh();}, [refresh]);
  useEffect(() => {
    const sync = () => {if (document.visibilityState === 'visible') void refresh();};
    document.addEventListener('visibilitychange', sync);
    return () => document.removeEventListener('visibilitychange', sync);
  }, [refresh]);
  return <Auth.Provider value={{user, loading, error, refresh, accept}}>{children}</Auth.Provider>;
}
function Layout() {
  const {user, loading, error, refresh} = useContext(Auth), notify = useContext(Notice);
  const location = useLocation(), navigate = useNavigate();
  const uploadTo = user ? '/upload' : '/login?next=/upload';
  const uploadState = user ? {backgroundLocation: location} : undefined;
  async function logout() {try {await api('/auth/logout', {method: 'POST'}); await refresh(); navigate('/'); notify('Bạn đã đăng xuất.');} catch (e) {notify(messageOf(e));}}
  return <div className="app-shell">
    <aside className="sidebar"><Brand/><div className="sidebar-caption">MỘT GÓC NHÌN RIÊNG</div>
      <nav aria-label="Điều hướng chính">
        <NavLink to="/" end><Home size={23}/><span>Trang chủ</span></NavLink>
        <Link to={uploadTo} state={uploadState} className={location.pathname === '/upload' ? 'active' : ''}><ImagePlus size={23}/><span>Tạo ảnh mới</span></Link>
        <NavLink to="/me"><Grid2X2 size={23}/><span>Ảnh của tôi</span></NavLink>
        <NavLink to="/account"><CircleUserRound size={23}/><span>Tài khoản</span></NavLink>
      </nav>
      <div className="sidebar-bottom"><div className="sidebar-note">Những điều bình thường.<br/>Những khoảnh khắc đặc biệt.</div>
        {user ? <div className="sidebar-user"><Avatar name={user.displayName}/><div><strong>{user.displayName}</strong><span>Góc ảnh của bạn</span></div><button className="icon-button" aria-label="Đăng xuất" onClick={() => void logout()}><LogOut size={18}/></button></div> : <Link className="button button-dark sidebar-login" to="/login">Đăng nhập</Link>}
        <span className="sidebar-footer">LUMA PHOTO JOURNAL</span>
      </div>
    </aside>
    <header className="mobile-header"><Brand/><Link className="icon-button" to={uploadTo} state={uploadState} aria-label="Tạo ảnh mới"><Plus/></Link></header>
    <main className="main-content">{error && <div className="connection-banner" role="alert">{error}<button onClick={() => void refresh()}>Kết nối lại</button></div>}<Outlet/></main>
    <nav className="bottom-nav" aria-label="Điều hướng mobile"><NavLink end to="/" aria-label="Trang chủ"><Home/></NavLink><Link to={uploadTo} state={uploadState} aria-label="Tạo ảnh mới"><ImagePlus/></Link><NavLink to="/me" aria-label="Ảnh của tôi"><Grid2X2/></NavLink><NavLink to="/account" aria-label="Tài khoản"><CircleUserRound/></NavLink></nav>
    {loading && <span className="sr-only" role="status">Đang kiểm tra phiên đăng nhập</span>}
  </div>;
}
function useListing(mine: boolean) {
  const [params] = useSearchParams(), {user, loading: authLoading} = useContext(Auth);
  const raw = Number(params.get('page') ?? 1), page = Number.isSafeInteger(raw) && raw > 0 ? raw : 1;
  const [data, setData] = useState<Listing | null>(null), [error, setError] = useState(''), [loading, setLoading] = useState(true), [retry, setRetry] = useState(0);
  useEffect(() => {
    if (mine && (!user || authLoading)) {setLoading(authLoading); return;}
    const controller = new AbortController();
    setLoading(true); setError(''); setData(null);
    api<Listing>(`${mine ? '/me/photos' : '/photos'}?page=${page}`, {signal: controller.signal}).then(setData).catch(e => {if (!controller.signal.aborted) setError(messageOf(e));}).finally(() => {if (!controller.signal.aborted) setLoading(false);});
    return () => controller.abort();
  }, [mine, page, retry, user?.id, authLoading]);
  return {data, error, loading, retry: () => setRetry(v => v+1)};
}
function ResponsivePhoto({photo, eager = false, grid = false}: {photo: Photo; eager?: boolean; grid?: boolean}) {
  const [loaded, setLoaded] = useState(false), [failed, setFailed] = useState(false), [retry, setRetry] = useState(0);
  const variants = [...photo.variants].sort((a,b) => a.width-b.width);
  const fallback = variants.find(v => v.width >= (grid ? 320 : 960)) ?? variants[variants.length-1];
  const suffix = retry ? `?retry=${retry}` : '';
  return <div className={`photo-frame ${grid ? 'square-frame' : ''} ${loaded ? 'is-loaded' : ''}`} style={grid ? undefined : {aspectRatio: `${photo.width}/${photo.height}`}}>
    {!loaded && !failed && <div className="image-skeleton" aria-hidden="true"/>}
    {!failed ? <img key={retry} src={fallback.url+suffix} srcSet={variants.map(v => `${v.url+suffix} ${v.width}w`).join(', ')}
      sizes={grid ? '(max-width: 767px) calc((100vw - 40px) / 3), (max-width: 1040px) calc((100vw - 152px) / 3), 292px' : '(max-width: 767px) calc(100vw - 32px), 640px'}
      width={photo.width} height={photo.height} loading={eager ? 'eager' : 'lazy'} fetchPriority={eager ? 'high' : 'auto'} decoding="async" alt={photo.alt}
      onLoad={() => setLoaded(true)} onError={() => setFailed(true)}/> : <div className="image-error"><Camera size={28}/><span>Chưa tải được ảnh</span><button type="button" onClick={event => {event.preventDefault(); event.stopPropagation(); setFailed(false); setLoaded(false); setRetry(v => v+1);}}><RefreshCw size={16}/> Thử lại</button></div>}
  </div>;
}
function PhotoCard({photo, eager = false}: {photo: Photo; eager?: boolean}) {
  return <article className="photo-card"><div className="photo-card-header"><Avatar name={photo.owner.displayName}/><div className="author"><strong>{photo.owner.displayName}</strong><time dateTime={photo.createdAt}>{new Intl.DateTimeFormat('vi-VN', {day: 'numeric', month: 'long'}).format(new Date(photo.createdAt))}</time></div><Link className="icon-button" to={`/photos/${photo.id}`} aria-label={`Xem chi tiết ${photo.title || photo.alt}`}><MoreHorizontal size={21}/></Link></div>
    <ZoomablePhoto photo={photo}><Link className="photo-link" to={`/photos/${photo.id}`}><ResponsivePhoto photo={photo} eager={eager}/></Link></ZoomablePhoto>
    <div className="photo-card-caption"><span className="caption-label">KHOẢNH KHẮC</span>{photo.title && <h2><Link to={`/photos/${photo.id}`}>{photo.title}</Link></h2>}<p>{photo.alt}</p><Link className="detail-link" to={`/photos/${photo.id}`}>Xem ảnh <ArrowUpRight size={15}/></Link></div>
  </article>;
}
function Pagination({data}: {data: Listing}) {
  const totalPages = Math.ceil(data.total/24), [params] = useSearchParams();
  if (totalPages <= 1) return null;
  function pageLink(page: number) {const next = new URLSearchParams(params); next.set('page', String(page)); return `?${next}`;}
  return <nav className="pagination" aria-label="Phân trang">{data.page > 1 ? <Link to={pageLink(data.page-1)}><ChevronLeft size={18}/> Trước</Link> : <span/>}<span>Trang {data.page} / {totalPages}</span>{data.page < totalPages ? <Link to={pageLink(data.page+1)}>Sau <ChevronRight size={18}/></Link> : <span/>}</nav>;
}
function Empty({mine = false}: {mine?: boolean}) {
  const {user} = useContext(Auth), location = useLocation();
  return <div className="empty-state"><div className="empty-art"><Images size={40} strokeWidth={1.2}/><span className="empty-spark">✦</span></div><span className="eyebrow">MỌI CÂU CHUYỆN ĐỀU CÓ ĐIỂM BẮT ĐẦU</span><h2>{mine ? 'Góc ảnh đang chờ bạn.' : 'Khoảnh khắc đầu tiên.'}</h2><p>{mine ? 'Một chuyến đi, một buổi chiều, hay một điều thật nhỏ. Hãy lưu lại góc nhìn của bạn.' : 'Chia sẻ một góc nhìn, lưu lại một điều đáng nhớ. Bức ảnh đầu tiên có thể là của bạn.'}</p><Link className="button button-dark" to={user ? '/upload' : '/login?next=/upload'} state={user ? {backgroundLocation: location} : undefined}><Plus size={18}/> Chia sẻ ảnh đầu tiên</Link></div>;
}
function ErrorState({error, retry}: {error: string; retry: () => void}) {return <div className="error-state" role="alert"><Camera size={30}/><h2>Chưa thể mở góc ảnh</h2><p>{error}</p><button className="button button-outline" onClick={retry}><RefreshCw size={16}/> Thử lại</button></div>;}
function Feed() {
  const {data, error, loading, retry} = useListing(false), {user} = useContext(Auth), location = useLocation();
  return <div className="feed-layout"><div className="feed-column"><header className="page-heading"><div><span className="eyebrow">LUMA COMMUNITY</span><h1>Mỗi ảnh, một câu chuyện<span>.</span></h1><p>Những khoảnh khắc qua nhiều góc nhìn.</p></div><span className="latest-tag">Mới nhất</span></header>
    {loading ? <FeedSkeleton/> : error ? <ErrorState error={error} retry={retry}/> : data && data.photos.length ? <><div className="feed-list">{data.photos.map((photo,i) => <PhotoCard key={photo.id} photo={photo} eager={i === 0}/>)}</div><Pagination data={data}/><div className="feed-end"><span>✦</span><p>Một chút chậm lại. Một góc nhìn mới.</p></div></> : <Empty/>}
  </div><aside className="feed-aside"><div className="journal-card"><span className="eyebrow">GÓC NHỎ CỦA CHÚNG MÌNH</span><div className="journal-mark">l<span>✦</span></div><h2>Đẹp từ những<br/>điều bình thường.</h2><p>Không cần một dịp đặc biệt để chia sẻ một khoảnh khắc đáng nhớ.</p><Link to={user ? '/upload' : '/login?next=/upload'} state={user ? {backgroundLocation: location} : undefined}>Kể câu chuyện của bạn <Plus size={17}/></Link></div><div className="aside-note">Ảnh của bạn. Góc nhìn của bạn.<br/>Một không gian để lưu giữ.</div><span className="aside-copyright">© {new Date().getFullYear()} Luma</span></aside></div>;
}
function FeedSkeleton() {return <div className="feed-skeleton" aria-label="Đang tải ảnh" role="status"><div className="skeleton-author"/><div className="skeleton-photo"/><div className="skeleton-line"/><div className="skeleton-line short"/></div>;}
function RequireAuth({children}: {children: ReactNode}) {
  const {user, loading, error, refresh} = useContext(Auth), location = useLocation();
  if (loading) return <FeedSkeleton/>;
  if (error) return <ErrorState error={error} retry={() => void refresh()}/>;
  if (!user) return <Navigate to={`/login?next=${encodeURIComponent(location.pathname)}`} replace/>;
  return <>{children}</>;
}
function MyPhotos() {
  const {user} = useContext(Auth), {data, error, loading, retry} = useListing(true), location = useLocation();
  return <RequireAuth><section className="profile-page"><header className="profile-header"><Avatar name={user?.displayName ?? ''} large/><div><span className="eyebrow">GÓC NHÌN CỦA BẠN</span><h1>{user?.displayName}</h1><p>{data ? <><strong>{data.total}</strong> khoảnh khắc đã lưu</> : 'Những điều bạn muốn giữ lại.'}</p></div><Link className="button button-dark" to="/upload" state={{backgroundLocation: location}}><Plus size={18}/> Thêm ảnh</Link></header><div className="profile-tabs"><span><Grid2X2 size={16}/> ẢNH CỦA TÔI</span></div>
    {loading ? <FeedSkeleton/> : error ? <ErrorState error={error} retry={retry}/> : data?.photos.length ? <><div className="photo-grid">{data.photos.map((photo,i) => <Link key={photo.id} to={`/photos/${photo.id}`} aria-label={photo.title || photo.alt}><ResponsivePhoto photo={photo} grid eager={i === 0}/><span className="grid-caption">{photo.title || photo.alt}</span></Link>)}</div><Pagination data={data}/></> : <Empty mine/>}
  </section></RequireAuth>;
}
function useDialog(onClose: () => void) {
  const ref = useRef<HTMLDivElement>(null), closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null, overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const root = ref.current;
    root?.focus();
    function key(event: KeyboardEvent) {
      if (event.key === 'Escape') {event.preventDefault(); closeRef.current();}
      if (event.key !== 'Tab' || !root) return;
      const nodes = [...root.querySelectorAll<HTMLElement>('button:not(:disabled), a[href], input:not(:disabled), textarea:not(:disabled), [tabindex="0"]')].filter(el => el.getClientRects().length);
      if (!nodes.length) {event.preventDefault(); root.focus(); return;}
      const first = nodes[0], last = nodes[nodes.length-1];
      if (event.shiftKey && (document.activeElement === first || document.activeElement === root)) {event.preventDefault(); last.focus();}
      else if (!event.shiftKey && (document.activeElement === last || document.activeElement === root)) {event.preventDefault(); first.focus();}
    }
    document.addEventListener('keydown', key);
    return () => {document.body.style.overflow = overflow; document.removeEventListener('keydown', key); previous?.focus();};
  }, []);
  return ref;
}
function Dialog({title, children, close, wide = false}: {title: string; children: ReactNode; close: () => void; wide?: boolean}) {
  const ref = useDialog(close);
  return <div className="dialog-overlay" onClick={event => {if (event.target === event.currentTarget) close();}}><div ref={ref} className={`dialog ${wide ? 'dialog-wide' : ''}`} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1}><header className="dialog-header"><h2>{title}</h2><button className="icon-button" onClick={close} aria-label="Đóng"><X size={21}/></button></header>{children}</div></div>;
}
function Detail() {
  const location = useLocation(), id = location.pathname.split('/')[2], {user} = useContext(Auth), notify = useContext(Notice), navigate = useNavigate();
  const [photo, setPhoto] = useState<Photo | null>(null), [error, setError] = useState(''), [retry, setRetry] = useState(0), [mode, setMode] = useState<'edit' | 'delete' | null>(null), [busy, setBusy] = useState(false), [actionError, setActionError] = useState('');
  useEffect(() => {const controller = new AbortController(); setPhoto(null); setError(''); api<Photo>(`/photos/${id}`, {signal: controller.signal}).then(setPhoto).catch(e => {if (!controller.signal.aborted) setError(messageOf(e));}); return () => controller.abort();}, [id,retry]);
  async function edit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); const data = new FormData(event.currentTarget); setBusy(true); setActionError('');
    try {setPhoto(await api<Photo>(`/photos/${id}`, {method:'PATCH', body: JSON.stringify({title: data.get('title'), alt: data.get('alt')})})); setMode(null); notify('Đã cập nhật thông tin ảnh.');} catch (e) {setActionError(messageOf(e));} finally {setBusy(false);}
  }
  async function remove() {
    setBusy(true); setActionError('');
    try {await api(`/photos/${id}`, {method: 'DELETE'}); setMode(null); navigate('/me'); notify('Ảnh đã được gỡ khỏi góc ảnh.');} catch (e) {setActionError(messageOf(e));} finally {setBusy(false);}
  }
  return <section className="detail-page"><Link className="back-link" to="/"><ArrowLeft size={17}/> Về trang chủ</Link>{error ? <ErrorState error={error} retry={() => setRetry(v=>v+1)}/> : !photo ? <FeedSkeleton/> : <><div className="detail-top"><div className="detail-author"><Avatar name={photo.owner.displayName}/><div><strong>{photo.owner.displayName}</strong><p>{new Date(photo.createdAt).toLocaleDateString('vi-VN')}</p></div></div>{user?.id === photo.ownerId && <div className="owner-actions"><button className="button button-outline" onClick={() => {setActionError(''); setMode('edit');}}><Pencil size={16}/> Sửa</button><button className="icon-button danger" onClick={() => {setActionError(''); setMode('delete');}} aria-label="Xóa ảnh"><Trash2 size={19}/></button></div>}</div><ZoomablePhoto photo={photo}><ResponsivePhoto photo={photo} eager/></ZoomablePhoto><div className="detail-caption"><span className="eyebrow">MỘT KHOẢNH KHẮC ĐƯỢC LƯU LẠI</span><h1>{photo.title || 'Không đề'}</h1><p>{photo.alt}</p><span className="image-dimensions">{photo.width} × {photo.height} px</span></div></>}
    {mode && <Dialog title={mode === 'edit' ? 'Sửa thông tin ảnh' : 'Xóa khoảnh khắc này?'} close={() => {if (!busy) setMode(null);}}>{mode === 'edit' ? <form className="dialog-body form-stack" onSubmit={event => void edit(event)}><label>Tiêu đề<input name="title" maxLength={160} defaultValue={photo?.title}/></label><label>Mô tả ảnh (alt text)<textarea name="alt" required maxLength={500} defaultValue={photo?.alt}/></label><p className="field-help">Mô tả nội dung để mọi người, kể cả người dùng trình đọc màn hình, hiểu được bức ảnh.</p>{actionError && <p role="alert" className="form-error">{actionError}</p>}<button className="button button-dark" disabled={busy}>{busy ? 'Đang lưu…' : 'Lưu thay đổi'}</button></form> : <div className="dialog-body"><p>Ảnh sẽ được gỡ khỏi gallery và các phiên bản sẽ được xóa khỏi kho lưu trữ. Bạn không thể hoàn tác thao tác này.</p>{actionError && <p role="alert" className="form-error">{actionError}</p>}<div className="dialog-actions"><button className="button button-outline" disabled={busy} onClick={() => setMode(null)}>Giữ lại</button><button className="button button-danger" disabled={busy} onClick={() => void remove()}>{busy ? 'Đang xóa…' : 'Xóa ảnh'}</button></div></div>}</Dialog>}
  </section>;
}
function AuthPage({register = false}: {register?: boolean}) {
  const {user, loading, error: sessionError, accept, refresh} = useContext(Auth), [params] = useSearchParams(), navigate = useNavigate();
  const next = ['/upload','/me','/account'].includes(params.get('next') ?? '') ? params.get('next')! : '/';
  const [busy,setBusy] = useState(false), [error,setError] = useState('');
  if (user && !loading) return <Navigate to={next} replace/>;
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); const data = new FormData(event.currentTarget); setBusy(true); setError('');
    try {accept(await api<Session>(register ? '/auth/register' : '/auth/login', {method:'POST', body: JSON.stringify(Object.fromEntries(data))})); navigate(next, {replace: true});}
    catch (e) {setError(messageOf(e)); if (e instanceof ApiError && e.code === 'CSRF') await refresh();} finally {setBusy(false);}
  }
  return <section className="auth-page"><div className="auth-art"><span className="eyebrow">THE ART OF NOTICING</span><div className="auth-art-frame"><div className="abstract-sun"/><div className="abstract-hill hill-one"/><div className="abstract-hill hill-two"/><span className="art-label">Nhìn chậm lại.<br/>Thấy nhiều hơn.</span></div><p>Một nơi dành cho những khoảnh khắc của bạn.</p></div><div className="auth-form-panel"><span className="eyebrow">CHÀO BẠN, ĐẾN VỚI LUMA</span><h1>{register ? 'Bắt đầu câu chuyện.' : 'Mừng bạn trở lại.'}</h1><p>{register ? 'Tạo một góc nhỏ để chia sẻ điều bạn thấy.' : 'Góc ảnh của bạn vẫn đang ở đây.'}</p><form className="form-stack" onSubmit={event => void submit(event)}>
    {register && <label>Tên hiển thị<input name="displayName" autoComplete="nickname" required maxLength={60} placeholder="Mọi người gọi bạn là gì?"/></label>}
    <label>Email<input type="email" name="email" autoComplete="email" required maxLength={254} placeholder="ban@example.com"/></label>
    <label>Mật khẩu<input name="password" type="password" autoComplete={register ? 'new-password' : 'current-password'} minLength={register ? 10 : undefined} maxLength={128} required placeholder={register ? 'Ít nhất 10 ký tự' : 'Nhập mật khẩu của bạn'}/></label>
    {(error || sessionError) && <p className="form-error" role="alert">{error || sessionError}</p>}
    <button className="button button-dark" disabled={busy || loading || !!sessionError}>{busy ? <><LoaderCircle size={18} className="spin"/> Đang xử lý…</> : register ? 'Tạo tài khoản' : 'Đăng nhập'}</button>
  </form><p className="auth-switch">{register ? 'Đã có tài khoản?' : 'Chưa có góc ảnh riêng?'} <Link to={`${register ? '/login' : '/register'}?next=${encodeURIComponent(next)}`}>{register ? 'Đăng nhập' : 'Đăng ký'}</Link></p><Link className="auth-guest" to="/">Tiếp tục khám phá gallery</Link></div></section>;
}
function Account() {
  const {user,refresh} = useContext(Auth), notify = useContext(Notice), navigate = useNavigate();
  const [busy,setBusy] = useState(false);
  async function logout() {setBusy(true); try {await api('/auth/logout',{method:'POST'}); await refresh(); navigate('/'); notify('Bạn đã đăng xuất.');} catch (e) {notify(messageOf(e));} finally {setBusy(false);}}
  return <RequireAuth><section className="account-page"><span className="eyebrow">KHÔNG GIAN CÁ NHÂN</span><h1>Tài khoản của bạn.</h1><div className="account-card"><Avatar name={user?.displayName ?? ''} large/><h2>{user?.displayName}</h2><p>{user?.email}</p><Link className="button button-outline" to="/me"><Grid2X2 size={17}/> Mở góc ảnh của tôi</Link><button className="text-button danger" disabled={busy} onClick={() => void logout()}><LogOut size={17}/> {busy ? 'Đang đăng xuất…' : 'Đăng xuất'}</button></div></section></RequireAuth>;
}
type Draft = {id: string; file: File; url: string; title: string; alt: string; result?: UploadResult};
function UploadDialog() {
  const {user,loading} = useContext(Auth), location = useLocation(), navigate = useNavigate(), notify = useContext(Notice);
  const [drafts,setDrafts] = useState<Draft[]>([]), [error,setError] = useState(''), [busy,setBusy] = useState(false), [progress,setProgress] = useState(0), [dragging,setDragging] = useState(false);
  const [limits,setLimits] = useState({maxFiles: 5, maxFileBytes: 10*1024**2, maxPixels: 40_000_000});
  const draftRef = useRef(drafts), abortRef = useRef<(() => void) | null>(null), inputRef = useRef<HTMLInputElement>(null);
  draftRef.current = drafts;
  useEffect(() => {api<typeof limits>('/config').then(setLimits).catch(() => {}); return () => {for (const d of draftRef.current) URL.revokeObjectURL(d.url); abortRef.current?.();};}, []);
  const background = (location.state as {backgroundLocation?: Location} | null)?.backgroundLocation;
  const close = () => {
    if (busy) {notify('Ảnh đang được gửi. Vui lòng chờ kết quả trước khi đóng.'); return;}
    if (drafts.some(d => d.result?.ok)) navigate('/me', {replace:true});
    else if (background) navigate(-1); else navigate('/');
  };
  if (!loading && !user) return <Navigate to="/login?next=/upload" replace/>;
  function add(files: File[]) {
    if (busy) return;
    setError('');
    if (drafts.length + files.length > limits.maxFiles) {setError(`Mỗi lần chỉ được chọn tối đa ${limits.maxFiles} ảnh.`); return;}
    if (files.some(f => !['image/jpeg','image/png'].includes(f.type))) {setError('Chỉ chọn ảnh JPEG hoặc PNG.'); return;}
    const oversized = files.filter(f => f.size > limits.maxFileBytes);
    const accepted = files.filter(f => f.size <= limits.maxFileBytes);
    if (oversized.length) setError(`Đã bỏ ${oversized.length} ảnh vượt ${Math.round(limits.maxFileBytes/1024**2)} MiB. ${accepted.length ? 'Các ảnh còn lại vẫn được chọn.' : 'Hãy chọn ảnh nhỏ hơn.'}`);
    if (accepted.length) setDrafts(old => [...old, ...accepted.map(file => ({id: crypto.randomUUID(), file, url: URL.createObjectURL(file), title:'', alt:''}))]);
  }
  function remove(id: string) {setDrafts(old => old.filter(d => {if (d.id === id) {URL.revokeObjectURL(d.url); return false;} return true;}));}
  function update(id: string, key: 'title' | 'alt', value: string) {setDrafts(old => old.map(d => d.id === id ? {...d,[key]:value} : d));}
  async function submit(event: FormEvent) {
    event.preventDefault(); const pending = drafts.filter(d => !d.result?.ok);
    if (!pending.length) {close(); return;}
    if (pending.some(d => !d.alt.trim())) {setError('Hãy nhập mô tả cho từng ảnh trước khi chia sẻ.'); return;}
    const form = new FormData();
    form.append('metadata', JSON.stringify(pending.map(d => ({title:d.title,alt:d.alt}))));
    for (const d of pending) form.append('photos',d.file);
    setBusy(true); setError(''); setProgress(0);
    const request = upload(form,setProgress); abortRef.current = request.abort;
    try {
      const data = await request.promise;
      setDrafts(old => old.map(d => {const i = pending.findIndex(p => p.id === d.id); return i >= 0 ? {...d,result:data.results[i]} : d;}));
      const count = data.results.filter(r=>r.ok).length;
      if (count) notify(`Đã chia sẻ ${count} khoảnh khắc.`);
    } catch (e) {setError(messageOf(e));} finally {setBusy(false); abortRef.current = null;}
  }
  const pending = drafts.filter(d => !d.result?.ok), complete = drafts.length > 0 && !pending.length;
  return <Dialog title="Chia sẻ khoảnh khắc" close={close} wide><form className="upload-form" onSubmit={event => void submit(event)}><div className="upload-intro"><span className="eyebrow">GÓC NHÌN CỦA BẠN, CÂU CHUYỆN CỦA BẠN</span><p>Một tấm ảnh cũng đủ để kể nhiều điều.</p></div>
    <input ref={inputRef} className="sr-only" type="file" accept="image/jpeg,image/png" multiple aria-label="Chọn ảnh JPEG hoặc PNG" disabled={busy || complete} onChange={event => {add(Array.from(event.target.files ?? [])); event.target.value='';}}/>
    {!complete && <button type="button" className={`dropzone ${dragging ? 'dragging' : ''} ${drafts.length ? 'dropzone-compact' : ''}`} disabled={busy || drafts.length >= limits.maxFiles} onClick={() => inputRef.current?.click()} onDragOver={event => {event.preventDefault(); if (!busy) setDragging(true);}} onDragLeave={() => setDragging(false)} onDrop={event => {event.preventDefault(); setDragging(false); add(Array.from(event.dataTransfer.files));}}><span className="dropzone-icon"><UploadCloud size={drafts.length ? 24 : 38} strokeWidth={1.3}/></span><strong>{drafts.length ? 'Thêm một khoảnh khắc' : 'Thả những khoảnh khắc vào đây'}</strong><span>hoặc bấm để chọn ảnh</span><small>JPEG, PNG · Tối đa {limits.maxFiles} ảnh · {Math.round(limits.maxFileBytes/1024**2)} MiB/ảnh</small></button>}
    <div className="upload-drafts">{drafts.map((draft,i) => <div key={draft.id} className={`upload-draft ${draft.result?.ok ? 'draft-success' : ''}`}><div className="draft-preview"><img src={draft.url} alt={`Xem trước ${draft.file.name}`}/><span>{String(i+1).padStart(2,'0')}</span></div><div className="draft-fields"><div className="draft-file"><strong>{draft.file.name}</strong><span>{(draft.file.size/1024**2).toFixed(1)} MiB</span>{!draft.result?.ok && <button type="button" className="icon-button" aria-label={`Bỏ ${draft.file.name}`} disabled={busy} onClick={() => remove(draft.id)}><X size={17}/></button>}</div><label>Tiêu đề <span>(tùy chọn)</span><input value={draft.title} maxLength={160} disabled={busy || draft.result?.ok} onChange={e => update(draft.id,'title',e.target.value)} placeholder="Đặt tên cho khoảnh khắc này"/></label><label>Mô tả ảnh <span>(bắt buộc)</span><textarea value={draft.alt} required={!draft.result?.ok} maxLength={500} disabled={busy || draft.result?.ok} onChange={e => update(draft.id,'alt',e.target.value)} placeholder="Bạn nhìn thấy gì trong bức ảnh?"/></label>{draft.result && <p className={draft.result.ok ? 'result-success' : 'form-error'} role="status">{draft.result.ok ? <><CheckCircle2 size={16}/> Đã chia sẻ</> : draft.result.error?.message}</p>}</div></div>)}</div>
    {error && <p className="form-error upload-error" role="alert">{error}</p>}
    {busy && <div className="upload-progress" role="status"><div className="progress-track"><span style={{width:`${progress}%`}}/></div><span>{progress < 100 ? `Đang gửi ảnh · ${progress}%` : 'Đang chuẩn hóa và lưu ảnh…'}</span></div>}
    {complete && <div className="upload-complete"><CheckCircle2 size={26}/><strong>Những khoảnh khắc đã được lưu lại.</strong><p>Chúng đang xuất hiện trong gallery và góc ảnh của bạn.</p></div>}
    <footer className="upload-footer"><span>{drafts.length}/{limits.maxFiles} ảnh{drafts.some(d=>d.result?.ok) ? ` · ${drafts.filter(d=>d.result?.ok).length} đã chia sẻ` : ''}</span><button className="button button-dark" disabled={busy || loading || (!drafts.length)}>{busy ? <><LoaderCircle size={17} className="spin"/> Đang xử lý…</> : complete ? <><Check size={17}/> Xem ảnh của tôi</> : drafts.some(d=>d.result) ? 'Thử lại ảnh chưa thành công' : 'Chia sẻ ảnh'}</button></footer>
  </form></Dialog>;
}
function AppRoutes() {
  const location = useLocation(), background = (location.state as {backgroundLocation?: Location} | null)?.backgroundLocation;
  const [notice,setNotice] = useState('');
  useEffect(() => {if (!notice) return; const timer = setTimeout(() => setNotice(''), 5000); return () => clearTimeout(timer);}, [notice]);
  useEffect(() => {window.scrollTo({top:0});}, [location.pathname,location.search]);
  return <Notice.Provider value={setNotice}><Routes location={background ?? location}><Route element={<Layout/>}><Route index element={<Feed/>}/><Route path="me" element={<MyPhotos/>}/><Route path="photos/:id" element={<Detail/>}/><Route path="login" element={<AuthPage/>}/><Route path="register" element={<AuthPage register/>}/><Route path="account" element={<Account/>}/><Route path="upload" element={<Feed/>}/><Route path="*" element={<div className="empty-state"><h1>Góc này chưa có câu chuyện.</h1><Link className="button button-dark" to="/">Về trang chủ</Link></div>}/></Route></Routes>{location.pathname === '/upload' && <UploadDialog/>}{notice && <div className="toast" role="status"><CheckCircle2 size={18}/>{notice}<button onClick={() => setNotice('')} className="icon-button" aria-label="Đóng thông báo"><X size={16}/></button></div>}</Notice.Provider>;
}
export function App() {return <AuthProvider><AppRoutes/></AuthProvider>;}
