# Antigravity Codex & Usage Stats (`antigravity-codex-stats`)

Bộ đôi **MCP App Plugin chính thức** dành cho **Google Antigravity** (hỗ trợ macOS, Linux và Windows) — tích hợp trực tiếp vào **Sidebar bên trái** (toàn trang) và **Side Pane bên phải** (`+`) mà **không cần bật cổng gỡ lỗi CDP**, **không can thiệp file ứng dụng** và **không dựng proxy chặn sửa traffic của Google**.

---

## Hai Plugin trong bộ công cụ

### 1. `Codex` (`plugins/agy-codex`) — Giao diện OpenAI Codex chuẩn Antigravity 2.0
Kết nối trực tiếp với **OpenAI Codex CLI** (`@openai/codex`), **`codex app-server`** và **`@openai/codex-sdk`** chính thức của OpenAI:

- **Đăng nhập chính chủ ngay trong giao diện:** hỗ trợ đăng nhập/đổi tài khoản **ChatGPT / Codex (OAuth)**, **Device Code**, hoặc **OpenAI API Key**; token do chính Codex quản lý cục bộ.
- **Hiển thị trực tiếp hạn mức Codex (`5h` & `Tuần`)** và tự động lấy toàn bộ danh sách model tài khoản Codex được cấp (VD: `GPT-6.2-Sol`, `GPT-6.2-Astra`, `GPT-6.1 Terra`, …).
- **Giao diện chat thiết kế đồng bộ với Antigravity 2.0:**
  - Sidebar bên trái quản lý **Dự án** + **Hội thoại gần đây** + hộp **Quota Codex**.
  - Luồng trả lời thoáng không viền kèm thanh thu gọn **`Worked for Xs · N suy luận · N lệnh · N sửa file`** theo thời gian thực.
  - Hỗ trợ bảng biểu Markdown, trích dẫn, khối mã có nút `Copy`, tách nhánh hội thoại (**`⑂ Nhánh mới`**), sửa/chạy lại tin nhắn và nút **`↗ Gửi sang Antigravity`** khi mở ở Side Pane.
  - **Ô nhập liệu nổi (Floating Composer Card) & Menu `Add Context` (`+`, `@`, `/`):**
    - Bảng nổi **`Add Context`** khi bấm dấu **`+`** đồng bộ 6 mục như Antigravity: **`Files`** (chọn nhiều file code/tài liệu/ảnh), **`Folder`** (đính kèm thêm thư mục ngữ cảnh `--add-dir`), **`Mentions`** (`@` tìm nhanh file/folder trong dự án & hội thoại cũ), **`Actions`** (`/` lệnh tắt `/review`, `/plan`, `/fix`, `/explain`, `/test`, `/web`, `/new`, `/project`), **`Browser`** (bật tìm kiếm Web trực tiếp `web_search="live"` & đính kèm URL) và **`Drive`** (tự nhận diện thư mục Google Drive đồng bộ hoặc mở đăng nhập/dán link Google Drive).
    - Tự động gợi ý trực tiếp khi gõ **`@`** (mention file/folder) hoặc **`/`** (actions) ngay trong ô chat mà không làm ngắt bộ gõ tiếng Việt IME.
    - Bảng chọn nổi **Model + Reasoning Effort** (`Low` → `Ultra`, có ghim `★` yêu thích) và nút chuyển quyền **`🔒 Chỉ đọc` / `⚡ Cho sửa file`**.
- **Quản lý dự án bằng đường dẫn Folder:** dán đường dẫn bất kỳ (`/path/...`, `~/...`, nháy từ Finder, `file://`), mở hộp thoại chọn folder của Finder (macOS), duyệt cây thư mục ngay trong khung, hoặc tạo mới folder nếu chưa có.
- **Kèm MCP tool `ask_codex`:** cho phép agent trong khung chat chính của Antigravity ủy quyền câu hỏi / review code sang model Codex chỉ bằng lời nhắc tự nhiên.

### 2. `Usage Stats` (`plugins/agy-stats`) — Thống kê Context Window, Cache & Chi phí (Read-only)
Động cơ phân tích viết bằng **Rust** kết hợp giao diện MCP App, **chỉ đọc** dữ liệu SQLite (`SQLITE_OPEN_READ_ONLY` + `PRAGMA query_only=ON`) và transcript cục bộ:

- **Tab `Context Live` + `Auto 10s`:** theo dõi trực tiếp phần trăm **Context Window** (`System Prompt`, `Subagents`, `Skills`, `Plugins`, `Tools`, `Chat Messages`, `Free Space`), số lần nén (`Compactions`), `Input mới / Cache Read`, `TPS / TTFT` và các model trong phiên.
- **Tổng quan nhiều ngày & Heatmap 53 tuần:** thống kê tổng hợp cho cả **Antigravity Desktop** và **Antigravity CLI**.
- **Phát hiện rớt Prompt Cache bất thường:** tự động đánh dấu các lượt bị mất cache đột ngột (`CLEARED` / `DROPPED` / `MISSED`) và danh sách lỗi/retry.
- **Đi kèm CLI độc lập `agy-stats`:** chạy trực tiếp trên terminal (`list`, `session`, `dashboard --days 30 --html dashboard.html`, `--json`).

---

## Yêu cầu hệ thống

- **Node.js 20+** (khuyến nghị Node.js 22 hoặc 24) và `npm`.
- **Rust (`cargo`)** để biên dịch `agy-stats` (cài nhanh tại [rustup.rs](https://rustup.rs/)). Nếu chỉ muốn cài riêng plugin **Codex**, không cần cài Rust (`--codex-only`).

---

## Cài đặt nhanh (1 lệnh)

### macOS & Linux

```bash
git clone https://github.com/nguyenthanhtiencanva-cmd/antigravity-codex-stats.git
cd antigravity-codex-stats
chmod +x install.sh uninstall.sh
./install.sh
```

Chỉ cài riêng 1 trong 2 plugin nếu muốn:

```bash
./install.sh --codex-only
./install.sh --stats-only
```

### Windows (PowerShell)

```powershell
git clone https://github.com/nguyenthanhtiencanva-cmd/antigravity-codex-stats.git
cd antigravity-codex-stats
powershell -ExecutionPolicy Bypass -File .\install.ps1
```

*(Hoặc thêm `-CodexOnly` / `-StatsOnly`.)*

---

## Cách mở trong Antigravity

Sau khi chạy script cài đặt, Antigravity sẽ tự nhận diện 2 plugin trong `~/.gemini/config/plugins/` mà không cần khởi động lại ứng dụng:

1. **Mở toàn trang từ Sidebar bên trái:** bấm vào mục **Codex** hoặc **Usage Stats**.
2. **Mở song song ở Side Pane bên phải:** bấm dấu **`+`** trên thanh tab bên phải → chọn **Codex** hoặc **Usage Stats**.
3. **Bật / tắt / gỡ trong ứng dụng:** mở mục **Customizations → Installed → Plugins** trong Antigravity.

Để gỡ cài đặt bằng dòng lệnh (macOS/Linux):

```bash
./uninstall.sh
```

---

## Ghi công & Giấy phép

- Các module giải mã protobuf và phân tích telemetry (`plugins/agy-stats/src/protobuf.rs`, `telemetry.rs`) được kế thừa từ [BiViPi/antigravity-suite](https://github.com/BiViPi/antigravity-suite) và [WhiteBr1ck/agy-powertools](https://github.com/WhiteBr1ck/agy-powertools) theo giấy phép MIT.
- Tích hợp giao diện sử dụng chuẩn chính thức [@modelcontextprotocol/ext-apps](https://github.com/modelcontextprotocol/ext-apps) và [@openai/codex-sdk](https://www.npmjs.com/package/@openai/codex-sdk).
- Phát hành theo giấy phép [MIT](LICENSE).
