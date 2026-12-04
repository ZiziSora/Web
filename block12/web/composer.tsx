import { useEffect, useRef, useState, type FormEvent } from 'react';
import { EditorContent, useEditor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import { Bold, Check, ImagePlus, Italic, Link2, List, ListOrdered, Send, X } from 'lucide-react';
import { isHttpUrl } from '../shared/url.js';
import type { Room } from '../shared/protocol.js';
import type { ChatClient } from './chat-client.js';

export function Composer({ client, room, visible }: { client: ChatClient; room: Room; visible: boolean }) {
  const cache = client.state(room.id);
  const pending = cache.pending;
  const [file, setFile] = useState<File>();
  const [uploading, setUploading] = useState(false);
  const [failure, setFailure] = useState('');
  const [hasText, setHasText] = useState(Boolean(pending?.draft.html));
  const [preview, setPreview] = useState('');
  const [linkOpen, setLinkOpen] = useState(false);
  const [linkValue, setLinkValue] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const busy = useRef(false);
  const editor = useEditor({
    extensions: [StarterKit.configure({
      blockquote: false, code: false, codeBlock: false, heading: false, horizontalRule: false,
      strike: false, underline: false, link: { openOnClick: false, autolink: false, linkOnPaste: false,
        isAllowedUri: value => isHttpUrl(value) },
    })],
    content: pending?.draft.html,
    editorProps: { attributes: { 'aria-label': 'Nội dung tin nhắn', role: 'textbox', 'aria-multiline': 'true' } },
    onUpdate: ({ editor: current }) => setHasText(!current.isEmpty),
    shouldRerenderOnTransaction: true,
  });

  useEffect(() => {
    editor?.setEditable(!pending && !uploading);
  }, [editor, pending, uploading]);

  useEffect(() => {
    if (!file) return;
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => { URL.revokeObjectURL(url); setPreview(''); };
  }, [file]);

  useEffect(() => {
    if (!cache.sentId || !editor) return;
    editor.commands.clearContent();
    setFile(undefined);
    setFailure('');
  }, [cache.sentId, editor]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!editor || !visible || !client.grant || busy.current || pending || (!hasText && !file)) return;
    busy.current = true;
    setFailure('');
    const html = editor.getHTML();
    try {
      let uploadId: string | undefined;
      if (file) {
        setUploading(true);
        uploadId = await client.upload(room.id, file);
      }
      client.submit(room.id, { clientMessageId: crypto.randomUUID(), html, uploadId });
    } catch (error) {
      setFailure(error instanceof Error ? error.message : 'Không tải được ảnh.');
    } finally {
      setUploading(false);
      busy.current = false;
    }
  }

  function setLink(event: FormEvent) {
    event.preventDefault();
    if (linkValue.trim() && !isHttpUrl(linkValue.trim())) {
      setFailure('Nhập địa chỉ http:// hoặc https:// đầy đủ.');
      return;
    }
    if (linkValue.trim()) editor?.chain().focus().extendMarkRange('link').setLink({ href: linkValue.trim() }).run();
    else editor?.chain().focus().extendMarkRange('link').unsetLink().run();
    setFailure('');
    setLinkOpen(false);
  }

  const blocked = Boolean(pending || uploading || !editor);
  return <section className="composer-shell" hidden={!visible} aria-label={`Soạn tin · ${room.name}`}>
    <form className="composer" onSubmit={event => void submit(event)}>
      <div className="toolbar" aria-label="Định dạng">
        <button type="button" title="Đậm" aria-label="Đậm" aria-pressed={editor?.isActive('bold') || false} disabled={blocked}
          onClick={() => editor?.chain().focus().toggleBold().run()}><Bold size={17} /></button>
        <button type="button" title="Nghiêng" aria-label="Nghiêng" aria-pressed={editor?.isActive('italic') || false} disabled={blocked}
          onClick={() => editor?.chain().focus().toggleItalic().run()}><Italic size={17} /></button>
        <span className="toolbar-divider" />
        <button type="button" title="Danh sách" aria-label="Danh sách" aria-pressed={editor?.isActive('bulletList') || false} disabled={blocked}
          onClick={() => editor?.chain().focus().toggleBulletList().run()}><List size={18} /></button>
        <button type="button" title="Danh sách đánh số" aria-label="Danh sách đánh số" aria-pressed={editor?.isActive('orderedList') || false}
          disabled={blocked} onClick={() => editor?.chain().focus().toggleOrderedList().run()}><ListOrdered size={18} /></button>
        <span className="toolbar-divider" />
        <button type="button" title="Liên kết" aria-label="Liên kết" disabled={blocked}
          aria-pressed={linkOpen || editor?.isActive('link') || false} onClick={() => {
            setLinkValue(editor?.getAttributes('link').href || '');
            setLinkOpen(value => !value);
          }}><Link2 size={18} /></button>
      </div>
      <div className="editor">
        {!hasText && <span className="editor-placeholder" aria-hidden="true">Nhắn trong {room.name}…</span>}
        <EditorContent editor={editor} />
      </div>
      {file && <div className="selected-image">
        {preview && <img src={preview} alt="" />}
        <span>{file.name}</span>
        <button type="button" disabled={blocked} aria-label="Bỏ ảnh" title="Bỏ ảnh"
          onClick={() => { setFile(undefined); setFailure(''); }}><X size={16} /></button>
      </div>}
      <div className="composer-actions">
        <input ref={input} type="file" accept="image/jpeg,image/png" aria-label="Tệp ảnh" hidden
          onChange={event => {
            setFile(event.target.files?.[0]);
            setFailure('');
            event.target.value = '';
          }} />
        <button className="attach-button" type="button" onClick={() => input.current?.click()} disabled={blocked}>
          <ImagePlus size={18} /><span>Đính kèm ảnh</span>
        </button>
        <button className="primary send" type="submit" disabled={blocked || !client.grant || (!hasText && !file)}>
          <Send size={16} /> Gửi tin
        </button>
      </div>
    </form>
    {linkOpen && <form className="link-row" onSubmit={setLink}>
      <input aria-label="Địa chỉ liên kết" placeholder="https://..." value={linkValue} onChange={event => setLinkValue(event.target.value)} />
      <button className="primary" type="submit">Áp dụng</button>
      <button type="button" aria-label="Đóng ô liên kết" onClick={() => setLinkOpen(false)}><X size={16} /></button>
    </form>}
    <div className="delivery">
      {uploading && <span role="status">Đang tải ảnh</span>}
      {pending?.status === 'sending' && <span role="status">Đang gửi</span>}
      {cache.sentId && !pending && !uploading && <span className="success" role="status"><Check size={14} /> Đã gửi</span>}
      {pending?.detail && <span role="alert">{pending.detail}</span>}
      {failure && <span role="alert">{failure}</span>}
      {pending?.status === 'retry' && <button type="button" disabled={!client.grant} onClick={() => client.retry()}>Thử lại</button>}
      {pending?.status === 'rejected' && <button type="button" onClick={() => {
        client.editRejected();
        setFailure('');
      }}>Sửa bản nháp</button>}
      {failure && file && !pending && !uploading && <button type="button" disabled={!client.grant}
        onClick={event => void submit(event)}>Thử lại</button>}
    </div>
  </section>;
}
