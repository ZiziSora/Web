"""Build the offline HTML deck and speaker script from the same slide content."""

from html import escape
from pathlib import Path


ROOT = Path(__file__).resolve().parent
SLIDES = []


def code(text):
    return f"<code>{escape(text)}</code>"


def pre(text):
    return f"<pre>{code(text.strip())}</pre>"


def table(headers, rows, style=""):
    head = "".join(f'<th scope="col">{escape(label)}</th>' for label in headers)
    body = "".join(
        f'<tr><th scope="row">{first}</th>'
        + "".join(f"<td>{cell}</td>" for cell in rest)
        + "</tr>"
        for first, *rest in rows
    )
    return f'<table class="{style}"><thead><tr>{head}</tr></thead><tbody>{body}</tbody></table>'


def flow(label, *nodes):
    arrow = '<span class="connector" aria-hidden="true">→</span>'
    boxes = [f'<div class="node">{title}<small>{detail}</small></div>' for title, detail in nodes]
    return f'<div class="flow" role="group" aria-label="{escape(label)}">{arrow.join(boxes)}</div>'


def bullets(*items):
    return '<ul class="clean-list">' + "".join(f"<li>{item}</li>" for item in items) + "</ul>"


def callout(text, alert=False):
    return f'<div class="callout{" red" if alert else ""}">{text}</div>'


def slide(title, lead, body, seconds, speech, *, sources=(), example="", section="Thiết kế"):
    SLIDES.append(dict(title=title, lead=lead, body=body, seconds=seconds, speech=speech,
                       sources=sources, example=example, section=section))


slide(
    "Chat nhiều phòng",
    "",
    """<p class="cover-intro">Kiến trúc, đặc tả giao tiếp và các quyết định thiết kế</p>
    <div class="fact-row">
      <div><strong>2 phòng</strong><span>Phòng chung · Góc học tập</span></div>
      <div><strong>1 ảnh</strong><span>Tối đa trong mỗi tin nhắn</span></div>
      <div><strong>Lịch sử riêng</strong><span>Đọc lại sau tải trang hoặc restart API</span></div>
    </div>
    <p class="footnote">Đặc tả và kế hoạch nghiệm thu · 11 slide · 11 phút</p>""",
    35,
    "Người dùng nhập tên hiển thị, vào phòng và trao đổi giữa nhiều tab. "
    "Mỗi phòng giữ lịch sử riêng. Slide mô tả thiết kế đối chiếu với mã hiện có. "
    "Các kịch bản chạy toàn hệ thống là tiêu chí nghiệm thu.",
    section="Thiết kế đề xuất",
)

slide(
    "Kiến trúc hệ thống",
    "HTTP phục vụ lịch sử và ảnh. WebSocket mang sự kiện chat theo phòng.",
    flow(
        "Trình duyệt kết nối API qua HTTP và WebSocket",
        ("React · Vite", "Ô soạn thảo, danh sách tin<br>localhost:5182"),
        ("HTTP + WebSocket", "HTTP cho lịch sử / ảnh<br>WebSocket cho tham gia / gửi / nhận"),
        ("Express · ws", "Phiên ẩn danh, phòng đang tham gia<br>127.0.0.1:3012"),
    ) + """<div class="storage-branches">
      <div><h3>PostgreSQL · Supabase</h3><p>Prisma ghi phòng, tin nhắn và metadata ảnh vào schema <code>block12</code>.</p></div>
      <div><h3>SeaweedFS · S3</h3><p>API lưu file WebP vào bucket riêng. Docker giữ dữ liệu trong volume <code>chat-data</code>.</p></div>
    </div>""" + callout("Cổng S3 local là <strong>8334</strong>. Trình duyệt đọc ảnh qua API của phòng."),
    60,
    "Theo luồng từ tab đến API, rồi tách hai nơi lưu. PostgreSQL là nguồn lịch sử và thứ tự tin. "
    "SeaweedFS giữ file ảnh qua giao thức S3 giống Block11. Tệp Compose dành cho SeaweedFS. "
    "Supabase cung cấp PostgreSQL, còn cookie phiên do Express cấp.",
    sources=(("../vite.config.ts", "Vite proxy"), ("../api/server.ts", "API và Prisma"),
             ("../compose.yaml", "Compose SeaweedFS"), ("../../block11/api/src/storage.ts", "S3 tại Block11")),
    section="Kiến trúc",
)

slide(
    "Mô hình dữ liệu",
    "Mỗi phòng cấp số thứ tự riêng. Mỗi mã gửi chỉ tạo được một tin trong phiên.",
    flow(
        "Một Room có nhiều Message, một Message có tối đa một Upload",
        ("Room", "id · name · lastSeq"),
        ("Message", "roomId · seq · sessionId<br>clientMessageId · html · createdAt"),
        ("Upload", "roomId · sessionId · objectKey<br>status · expiresAt · messageId?"),
    ) + table(("Ràng buộc duy nhất", "Tác dụng"), [
        (code("(roomId, seq)"), "Xếp thứ tự trong phòng và đọc bù theo cursor."),
        (code("(sessionId, clientMessageId)"), "Gửi lại khi mất ACK vẫn trả tin đã lưu."),
        (code("Upload.messageId"), "Mỗi tin chỉ được gắn tối đa một ảnh."),
    ], "keys") + callout("File WebP nằm trong SeaweedFS. PostgreSQL lưu khóa object và thông tin ảnh."),
    55,
    "Room có nhiều Message, mỗi Message có thể gắn một Upload. Cập nhật lastSeq, tạo tin và "
    "gắn ảnh cùng transaction. Nếu transaction rollback thì số thứ tự cũng rollback. "
    "API trả HTML đã lọc và chỉ trả id, chiều rộng, chiều cao cho ảnh.",
    sources=(("../prisma/schema.prisma", "Prisma schema"), ("../api/messages.ts", "Lưu và xuất tin nhắn")),
    section="Kiến trúc",
)

slide(
    "Đặc tả HTTP",
    "Cookie nhận diện phiên. Header X-Join-Id ràng buộc lịch sử và ảnh với lượt tham gia hiện tại.",
    table(("Phương thức và đường dẫn", "Dữ liệu vào", "Kết quả"), [
        (code("POST /api/session"), "Origin của web", "204 · cấp cookie nếu chưa có phiên hợp lệ"),
        (code("GET /api/rooms"), "Cookie", f"200 · danh sách {code('{ id, name }')}"),
        (code("GET /api/rooms/:roomId/history"), f"{code('after')} hoặc {code('before')}", f"200 · {code('messages, nextAfter, nextBefore')}"),
        (code("POST /api/rooms/:roomId/uploads"), f"Multipart · đúng một trường {code('image')}", f"201 · {code('{ id, expiresAt }')}"),
        (code("GET /api/rooms/:roomId/images/:id"), "ID ảnh đã gắn với tin", "200 · image/webp"),
    ], "http-contract")
    + '<div class="request http-example"><b>GET</b> /api/rooms/chung/history?after=42<br>X-Join-Id: &lt;mã lượt tham gia hiện tại&gt;</div>',
    65,
    "Ba endpoint dưới cùng yêu cầu cookie và X-Join-Id đúng phòng, gắn với socket đang mở. "
    "Riêng request ghi và nâng cấp WebSocket phải có đúng Origin. Lịch sử trả tối đa 50 tin, "
    "giới hạn đến watermark của lượt tham gia. Dùng after để bù tin mới, before để xem tin cũ. "
    "Ví dụ giả sử watermark là 43. Mã lượt tham gia sai hoặc đã hết hiệu lực trả 403.",
    sources=(("../api/chat.ts", "HTTP handlers và kiểm tra lượt tham gia"),
             ("../shared/protocol.ts", "History và Message")),
    example="GET /api/rooms/chung/history?after=42\nX-Join-Id: <mã lượt tham gia>\n\n"
            '{"messages":[{"roomId":"chung","seq":43,\n'
            '  "clientMessageId":"abb1a960-66dd-4a59-be33-6537b53c9656",\n'
            '  "displayName":"An","html":"<p>Chào cả phòng!</p>",\n'
            '  "createdAt":"2026-12-04T03:00:00.000Z","image":null}],\n'
            ' "nextAfter":null,"nextBefore":null}',
    section="Đặc tả giao tiếp",
)

slide(
    "Đặc tả WebSocket",
    "Mỗi socket có một lượt tham gia. Khi đổi phòng, server thu hồi joinId cũ.",
    table(("Sự kiện", "Hướng", "Trường chính"), [
        (code("room.join"), "Client → API", code("requestId, roomId, displayName")),
        (code("room.joined"), "API → client", code("requestId, roomId, joinId, watermark")),
        (code("message.send"), "Client → API", code("joinId, clientMessageId, html, uploadId?")),
        (code("message.ack"), "API → tab gửi", code("joinId, message")),
        (code("message.created"), "API → tab cùng phòng", code("joinId, message")),
        (code("error"), "API → client", code("code, detail, requestId?, joinId?, clientMessageId?")),
    ], "ws-contract")
    + callout("Kết nối qua <strong>/ws</strong> bằng cookie hợp lệ. Server lấy phòng và tên hiển thị từ lượt tham gia."),
    65,
    "room.join dùng requestId để client nhận diện đúng phản hồi khi đổi phòng nhanh. "
    "message.send mang joinId nhưng không cần gửi roomId. ACK trả bản ghi chuẩn về tab gửi. "
    "Tab gửi có thể thấy cả ACK lẫn sự kiện phát và sẽ gộp chúng theo số thứ tự.",
    sources=(("../shared/protocol.ts", "Định nghĩa sự kiện JSON"), ("../api/chat.ts", "WebSocket handlers")),
    example='{"type":"message.send",\n'
            ' "joinId":"8c065f2e-f921-4b39-93d3-b3771d88fd04",\n'
            ' "clientMessageId":"abb1a960-66dd-4a59-be33-6537b53c9656",\n'
            ' "html":"<p>Chào cả phòng!</p>"}',
    section="Đặc tả giao tiếp",
)

slide(
    "Lưu tin trước khi phát",
    "Khi database commit thành công, server mới xác nhận và phát tin tới phòng.",
    flow(
        "Xác thực, transaction, commit, xác nhận và phát tin",
        ("Kiểm tra", "joinId · UUID · sanitize HTML"),
        ("Transaction", "Cấp seq · tạo tin · gắn ảnh"),
        ("Commit", "Tin xuất hiện trong lịch sử"),
        ("ACK và phát", "Đọc hàng đã lưu theo seq"),
    ) + table(("Tình huống", "Kết quả kỳ vọng"), [
        ("Lỗi ghi database", "Rollback và báo lỗi. Các tab khác không thấy tin."),
        ("Commit xong, ACK bị mất", "Thử lại cùng UUID và cùng dữ liệu để nhận bản ghi cũ."),
        ("Dùng lại UUID cho dữ liệu khác", f"Server trả {code('ID_CONFLICT')}."),
    ]) + callout("Bộ phát đọc bản ghi đã commit và quét lại mỗi giây để bắt các tin chưa phát."),
    70,
    "Lấy ví dụ tin số 43. Nếu tab gửi rớt mạng sau commit, tin 43 đã nằm trong DB. "
    "Khi gửi lại, server so khớp phòng, tên hiển thị, HTML đầu vào và uploadId qua requestHash. "
    "Bản ghi cũ được trả lại. Transaction dùng khóa duy nhất để xử lý cả gửi lặp đồng thời.",
    sources=(("../api/messages.ts", "Transaction và chống gửi lặp"), ("../api/chat.ts", "ACK và bộ phát")),
)

slide(
    "Đồng bộ khi kết nối lại",
    "Mỗi phòng có cursor riêng. Client tải bù đến watermark rồi gộp các sự kiện đến trong lúc chờ.",
    """<div class="timeline">
      <div><span class="number">42</span><h3>Tin cuối đã nhận</h3><p>Tab mất mạng sau khi lưu mốc 42 của phòng hiện tại.</p></div>
      <div><span class="number">46</span><h3>Mốc khi tham gia lại</h3><p><code>room.joined</code> trả watermark 46. HTTP đọc bù tin 43–46.</p></div>
      <div><span class="number">47</span><h3>Tin đến khi đang tải bù</h3><p>Client đệm sự kiện 47, sau đó gộp theo <code>(roomId, seq)</code>.</p></div>
    </div>""" + callout("Khi đổi phòng, client bỏ sự kiện có joinId cũ. Khi mất ACK, nút <strong>Thử lại</strong> giữ nguyên UUID của tin."),
    65,
    "Lần đầu mở một phòng, tab lấy 50 tin mới nhất đến watermark. Khi có mốc cũ của phòng, "
    "tab đọc các trang sau cursor đến watermark mới. Sự kiện trực tiếp có thể tới trước HTTP, "
    "nên giữ riêng đến khi tải bù xong. Kết thúc ví dụ với dãy 43 đến 47 xuất hiện theo thứ tự, mỗi tin một lần.",
    sources=(("../api/chat.ts", "Watermark và truy vấn theo cursor"),
             ("../web/chat-client.ts", "Tải bù, bộ đệm và retry")),
)

slide(
    "Tiptap và bước sanitize",
    "Tiptap tạo HTML từ ô soạn thảo. Express lọc nội dung trước khi ghi và phát tin.",
    """<div class="cols wide">
      <div><h3>Chọn trình soạn thảo</h3>"""
    + bullets(
        "<strong>Tiptap 3.35.1 · MIT</strong> có sẵn đoạn văn, đậm, nghiêng, danh sách, liên kết trong StarterKit. React tự dựng thanh công cụ.",
        "<strong>Quill</strong> có toolbar dựng sẵn, Delta và xuất HTML.",
        "<strong>Lexical</strong> tích hợp React, cấu hình tính năng qua extension.",
    )
    + """</div><div><h3>Chính sách tại server</h3>"""
    + pre("<p class=\"note\">Chào <strong>bạn</strong></p>\n→ <p>Chào <strong>bạn</strong></p>")
    + f"<p>{code('p, br, strong, em, ul, ol, li, a')}<br>Liên kết chỉ giữ {code('href')} tuyệt đối bằng HTTP(S).</p>"
    + "</div></div>"
    + callout("Tin mất hết chữ sau sanitize chỉ được gửi nếu có ảnh. Tên hiển thị được xử lý dưới dạng văn bản."),
    75,
    "Tiptap khớp bộ định dạng cần có và trả HTML trực tiếp qua getHTML. Quill hoặc Lexical cũng có "
    "thể đáp ứng. HTML từ trình duyệt luôn đi qua bộ lọc ở Express. Ví dụ thuộc tính class bị bỏ "
    "trong khi strong còn giữ. Chính sách cũng bỏ thuộc tính sự kiện và nội dung nhúng. "
    "Mã phiên bản 3.35.1 lấy từ package.json của Block12.",
    sources=(("../package.json", "Phiên bản hiện có"), ("../shared/content.ts", "Allowlist sanitize"),
             ("https://tiptap.dev/docs/editor/extensions/functionality/starterkit", "Tiptap StarterKit"),
             ("https://github.com/ueberdosis/tiptap/blob/main/LICENSE.md", "Giấy phép MIT"),
             ("https://quilljs.com/docs/api", "Quill API"),
             ("https://lexical.dev/docs/getting-started/react", "Lexical với React")),
)

slide(
    "Vòng đời ảnh đính kèm",
    "File được xác thực tại server, chuyển sang WebP và lưu vào bucket riêng tư.",
    flow(
        "Kiểm tra và xử lý ảnh, lưu vào S3, sau đó gắn vào tin",
        ("JPEG / PNG tĩnh", "Chữ ký và giải mã thật<br>≤ 10 MiB · ≤ 40 megapixel"),
        ("Sharp", "Xoay theo thông tin hướng<br>WebP ≤ 1600 × 1600 · bỏ metadata"),
        ("SeaweedFS", "Tạo Upload WRITING<br>PUT thành công → READY"),
        ("Gắn vào tin", "Cùng phiên, cùng phòng<br>Transaction → ATTACHED"),
    ) + table(("Trạng thái", "Cách xử lý"), [
        ("Upload lỗi", "Giữ nội dung đang soạn và tệp đã chọn để thử lại hoặc bỏ ảnh."),
        ("Ảnh chưa gắn quá 24 giờ", f"Worker nhận dọn bằng cập nhật có điều kiện, chuyển sang {code('DELETING')} rồi xóa object."),
        ("Ảnh đã gắn", "API kiểm tra lượt tham gia trước khi trả WebP cho tab trong phòng."),
    ]),
    65,
    "Mỗi tin có tối đa một upload. Backend ghi hàng WRITING trước khi PUT để còn dấu vết dọn "
    "nếu thao tác bị ngắt. Worker chạy khi API khởi động và mỗi năm phút. Khi xóa object lỗi, "
    "worker thử lại ở lần quét sau. Giữ draft là tiêu chí nghiệm thu của giao diện.",
    sources=(("../api/images.ts", "Kiểm tra tệp và chuyển WebP"),
             ("../api/uploads.ts", "Trạng thái và dọn ảnh"),
             ("../api/storage.ts", "S3 adapter")),
)

slide(
    "Kịch bản nghiệm thu",
    "Dùng ba tab, hai tab ở Phòng chung và một tab ở Góc học tập.",
    table(("Thao tác", "Tiêu chí đạt"), [
        ("Gửi tin có định dạng và ảnh", "Hai tab đúng phòng thấy cùng seq. PostgreSQL có tin, SeaweedFS có WebP tương ứng."),
        ("Đổi phòng, mất mạng rồi vào lại", "Đọc bù tin theo thứ tự, mỗi tin xuất hiện một lần và đúng phòng."),
        ("Gây lỗi DB, mất ACK, gửi lặp", "DB lỗi không phát tin. Mất ACK và gửi lại chỉ có một bản ghi."),
        ("File giả, upload lỗi, HTML ngoài allowlist", "Ảnh giả bị từ chối, bản nháp còn, HTML lưu đã được lọc."),
        ("Restart API, tải lại trang", "Lịch sử và ảnh đã gắn còn truy cập sau khi tham gia lại."),
    ], "test-matrix") + callout("<strong>Bằng chứng cần thu</strong> · DevTools HTTP/WS ↔ hàng Message/Upload ↔ object trong SeaweedFS."),
    65,
    "Đối chiếu cùng clientMessageId và seq giữa Network, giao diện và cơ sở dữ liệu. Sau đó dùng "
    "objectKey trong Upload để kiểm tra file trong SeaweedFS. Chạy thêm ca ảnh quá hạn để xác nhận "
    "ảnh chưa gắn được dọn còn ảnh đã gắn vẫn có thể xem. Các hàng trên mô tả kết quả mong đợi.",
    sources=(("../tests/content.test.ts", "Kiểm thử nội dung đã có trong mã"),),
    section="Nghiệm thu",
)

slide(
    "Giới hạn còn lại",
    "Thiết kế hướng tới demo nhiều tab trên một máy với một tiến trình API.",
    table(("Giới hạn", "Hệ quả"), [
        ("Một API instance", "Lượt tham gia hiện nằm trong bộ nhớ tiến trình. Sau restart, tab cần kết nối và tham gia lại."),
        ("Phiên ẩn danh", "Tên hiển thị do người dùng tự nhập. Đăng nhập và phân quyền nằm ngoài đề bài."),
        ("Phạm vi tính năng", "Phòng cố định, tối đa một ảnh mỗi tin. Quản lý phòng, online, sửa và xóa tin nằm ngoài phạm vi."),
        ("Trạng thái xác minh", "Cần chạy nghiệm thu toàn hệ thống với UI, Supabase và SeaweedFS thật trước khi báo kết quả."),
    ], "test-matrix")
    + callout("Điều cần chứng minh khi demo là <strong>đúng phòng, không trùng tin, và đọc lại được sau restart</strong>."),
    40,
    "Giải thích phạm vi demo một API instance. Trạng thái lượt tham gia có thể mất khi restart, "
    "còn history thuộc PostgreSQL và ảnh thuộc volume SeaweedFS. Chỉ công bố ca đã đạt sau khi "
    "có đối chiếu HTTP, WebSocket, DB và object trên môi trường chạy thật.",
    sources=(("../api/chat.ts", "Trạng thái lượt tham gia nằm trong tiến trình"),
             ("../compose.yaml", "Volume SeaweedFS")),
    section="Giới hạn",
)


def clock(seconds):
    return f"{seconds // 60}:{seconds % 60:02d}"


def notes_html(item):
    notes = f"<p><strong>{clock(item['seconds'])}</strong> · {escape(item['speech'])}</p>"
    if item["example"]:
        notes += "<h3>Ví dụ đặc tả</h3>" + pre(item["example"])
    if item["sources"]:
        notes += "<h3>Nguồn đối chiếu</h3><ul>" + "".join(
            f'<li><a href="{escape(path, quote=True)}">{escape(label)}</a></li>'
            for path, label in item["sources"]
        ) + "</ul>"
    return notes


def build():
    total = len(SLIDES)
    html = ["""<!doctype html>
<html lang="vi">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>Block12 · Chat nhiều phòng</title>
  <link rel="stylesheet" href="styles.css">
  <script defer src="slides.js"></script>
</head>
<body>
<div class="progress" aria-hidden="true"><div id="progress"></div></div>
<main class="stage"><div class="deck">"""]
    duration = clock(sum(item["seconds"] for item in SLIDES))
    script = [
        "# Block12 – Ghi chú thuyết trình",
        f"Thời lượng {duration}. Payload là ví dụ đặc tả. Bảng nghiệm thu mô tả kết quả cần xác minh.",
    ]
    for number, item in enumerate(SLIDES, start=1):
        title = escape(item["title"])
        heading = "h1" if number == 1 else "h2"
        css = " cover" if number == 1 else ""
        lead = f'<p class="lead">{escape(item["lead"])}</p>' if item["lead"] else ""
        html.append(
            f'<section class="slide{css}" id="slide-{number}" data-title="{title}" aria-labelledby="title-{number}">\n'
            f'<header class="masthead"><span class="issue">Block12 / Chat realtime</span>'
            f"<span>{escape(item['section'])}</span></header>\n"
            f'<{heading} id="title-{number}">{title}</{heading}>{lead}\n'
            f'<div class="body">{item["body"]}</div>\n'
            f'<footer class="footer"><span>Block12 · Kiến trúc và đặc tả</span>'
            f'<span>{number:02d} / {total:02d}</span></footer>\n'
            f'<div class="speaker-notes">{notes_html(item)}</div></section>'
        )
        script.append(f"## {number:02d}. {item['title']} · {clock(item['seconds'])}\n\n{item['speech']}")
        if item["example"]:
            script.append("Ví dụ đặc tả\n\n```text\n" + item["example"] + "\n```")
        if item["sources"]:
            script.append("\n".join(f"- [{label}]({path})" for path, label in item["sources"]))

    html.append(f"""</div></main>
<nav class="nav" aria-label="Điều khiển bài trình bày">
  <button id="previous" type="button" aria-label="Slide trước">Trước</button>
  <span class="counter" id="counter">01 / {total}</span>
  <button id="next" type="button" aria-label="Slide tiếp theo">Sau</button>
  <label for="slide-picker" class="live-announcement">Chọn slide</label>
  <select id="slide-picker"></select>
  <button id="notes-toggle" type="button" aria-controls="notes-drawer" aria-expanded="false">Ghi chú (N)</button>
  <button id="first" type="button">Về đầu</button>
  <button id="fullscreen" class="optional-control" type="button" aria-pressed="false">Toàn màn hình</button>
  <button id="print" class="optional-control" type="button">In / PDF</button>
  <span class="shortcut">← → chuyển slide</span>
</nav>
<aside id="notes-drawer" class="notes-drawer" role="dialog" aria-label="Ghi chú người trình bày" hidden>
  <header><strong>Ghi chú thuyết trình</strong><button id="notes-close" type="button">Đóng (Esc)</button></header>
  <div class="notes-content"></div>
</aside>
<div id="announcement" class="live-announcement" role="status" aria-live="polite"></div>
<noscript>JavaScript đang tắt. Cuộn để xem hoặc in toàn bộ slide. Ghi chú nằm trong SCRIPT.md.</noscript>
</body></html>""")
    (ROOT / "index.html").write_text("\n".join(html) + "\n", encoding="utf-8")
    (ROOT / "SCRIPT.md").write_text("\n\n".join(script) + "\n", encoding="utf-8")


if __name__ == "__main__":
    build()
