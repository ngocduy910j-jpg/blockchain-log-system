# 🔐 BlockLog Guard – Hệ Thống Bảo Vệ Toàn Vẹn Log An Ninh Mạng Bằng Blockchain

> **Đồ Án Chuyên Ngành** – Ứng dụng công nghệ Blockchain (Smart Contract Solidity) kết hợp hàm băm SHA-256 nhằm đảm bảo tính bất biến, phát hiện giả mạo và kiểm toán nhật ký an ninh mạng theo thời gian thực.

---

## 📖 1. Giới Thiệu Đề Tài

### Bài Toán Đặt Ra
Trong các hệ thống công nghệ thông tin và an ninh mạng (SOC/SIEM), file log là bằng chứng quan trọng để điều tra sự cố xâm nhập. Tuy nhiên, khi kẻ tấn công chiếm được quyền quản trị máy chủ hoặc cơ sở dữ liệu, chúng thường chỉnh sửa hoặc xóa các bản ghi log nhằm xóa dấu vết. Nếu chỉ lưu trữ ở cơ sở dữ liệu truyền thống, hệ thống rất khó phát hiện dữ liệu log đã bị âm thầm thay đổi.

### Giải Pháp Đề Xuất
**BlockLog Guard** giải quyết vấn đề trên bằng cách:
1. Chuẩn hóa nội dung log và tính toán mã băm **SHA-256** ngay tại thời điểm phát sinh sự kiện.
2. Lưu dữ liệu chi tiết trong **SQLite** để phục vụ tìm kiếm, lọc và thống kê nhanh.
3. Ghi dấu vân tay **SHA-256** lên **Smart Contract (`LogIntegrity.sol`)** trên mạng Blockchain (bất biến, không thể chỉnh sửa).
4. Khi kiểm tra tính toàn vẹn (**Verify**), hệ thống tính lại hash của bản ghi trong DB và đối chiếu trực tiếp với hash gốc trên Blockchain để phát hiện chính xác hành vi giả mạo.
5. Áp dụng **phân quyền theo vai trò (RBAC)** và ghi nhận đầy đủ **Audit Trail** cho mọi thao tác.

---

## 🛠️ 2. Công Nghệ Sử Dụng

| Thành Phần | Công Nghệ | Phiên Bản / Chi Tiết |
|---|---|---|
| **Frontend** | HTML5, CSS3, Vanilla JS, Chart.js | Giao diện Dark Security Dashboard, responsive, biểu đồ Chart.js v4.4 |
| **Backend** | Node.js, Express.js | REST API, xác thực JWT (HMAC-SHA256), mã hóa mật khẩu `scrypt` (`crypto`) |
| **Database** | SQLite (`better-sqlite3` / `@libsql/client`) | SQLite local (WAL) hoặc **Turso Cloud SQLite** khi deploy online |
| **Blockchain** | Solidity, Hardhat, Ethers.js | Smart Contract `LogIntegrity.sol` (Solidity `^0.8.19`), Ethers.js v6 |
| **Testing** | Hardhat Toolbox (Mocha & Chai) | Unit test Smart Contract tại `test/LogIntegrity.test.js` |

---

## 🏗️ 3. Kiến Trúc Hệ Thống

```
┌────────────────────────────────────────────────────────────────────┐
│                       FRONTEND (HTML/CSS/JS)                       │
│  /login | / (Dashboard) | /logs (Quản lý & Verify) | /audit        │
└───────────────────────────────┬────────────────────────────────────┘
                                │ HTTP REST API (Bearer JWT)
┌───────────────────────────────▼────────────────────────────────────┐
│                    BACKEND – Node.js + Express                     │
│  • Auth & RBAC (ADMIN / ANALYST / AUDITOR)                         │
│  • SHA-256 Hashing + Tamper/Restore Demo + Audit Trail             │
└──────────────┬──────────────────────────────────┬──────────────────┘
               │                                  │ JSON-RPC (Ethers.js v6)
┌──────────────▼───────────────┐     ┌────────────▼──────────────────┐
│      SQLite Database         │     │  Blockchain (Hardhat / RPC)   │
│  • users                     │     │  Contract: LogIntegrity.sol   │
│  • security_logs             │     │  • storeLogHash(id, hash)     │
│  • verify_history            │     │  • verifyLogIntegrity(id, h)  │
│  • audit_trail               │     │  • getLogHash(id)             │
└──────────────────────────────┘     └───────────────────────────────┘
```

---

## ✨ 4. Các Chức Năng Chính & Phân Quyền (RBAC)

### Chức Năng Hệ Thống
- **Đăng nhập & Phân quyền (RBAC):** Bảo vệ API bằng JWT Bearer token và kiểm tra quyền theo 3 vai trò (`ADMIN`, `ANALYST`, `AUDITOR`).
- **Dashboard Tổng Quan:** Thống kê tổng số log, phân loại theo mức độ (`CRITICAL`, `ERROR`, `WARNING`, `INFO`), số log đã ghi On-Chain, số log bị giả mạo, biểu đồ 7 ngày và tỷ lệ phân loại.
- **Quản Lý & Tìm Kiếm Log:** Xem danh sách log phân trang, tìm kiếm theo IP/mô tả/sự kiện/username, lọc theo mức độ và trạng thái nguyên vẹn, thêm log mới và tự động ghi hash lên Blockchain.
- **Kiểm Tra Toàn Vẹn (Verify):** So sánh SHA-256 hash hiện tại trong SQLite với hash bất biến trên Blockchain, hiển thị chi tiết so sánh hai mã hash và lưu lịch sử kiểm tra.
- **Mô Phỏng Tấn Công & Khôi Phục (Demo):** Cho phép Admin giả lập hành vi kẻ tấn công sửa/xóa nội dung log trong DB để kiểm chứng khả năng phát hiện giả mạo của Blockchain, sau đó khôi phục lại dữ liệu gốc.
- **Đồng Bộ On-Chain:** Cho phép Admin đồng bộ các log đang ở trạng thái `Off-Chain` lên Smart Contract khi kết nối lại Blockchain node.
- **Audit Trail & Quản Lý Tài Khoản:** Ghi nhận lịch sử thao tác hệ thống (`USER_LOGIN`, `LOG_CREATED`, `LOG_VERIFIED`, `LOG_TAMPERED`, `LOG_RESTORED`, `LOGS_SEEDED`, ...); Admin có thể tạo mới hoặc khóa/mở khóa tài khoản.

### Ma Trận Phân Quyền

| Chức Năng | ADMIN | ANALYST | AUDITOR |
|---|:---:|:---:|:---:|
| Xem Dashboard, Danh sách & Chi tiết Log | ✅ | ✅ | ✅ |
| Kiểm tra toàn vẹn (Verify đơn lẻ & hàng loạt) | ✅ | ✅ | ✅ |
| Xem Audit Trail & Lịch sử Verify | ✅ | ✅ | ✅ |
| Thêm log an ninh mới lên DB & Blockchain | ✅ | ✅ | ❌ |
| Tạo dữ liệu mẫu / Đồng bộ On-Chain | ✅ | ❌ | ❌ |
| Mô phỏng giả mạo / Khôi phục / Xóa demo | ✅ | ❌ | ❌ |
| Quản lý tài khoản người dùng | ✅ | ❌ | ❌ |

---

## 🔑 5. Tài Khoản Đăng Nhập Thử Nghiệm (Demo)

Hệ thống tự động khởi tạo sẵn 3 tài khoản thử nghiệm theo từng vai trò phục vụ kiểm tra và chấm điểm (không hiển thị công khai trên giao diện đăng nhập `/login`):

| Vai Trò | Username | Password | Mô Tả Quyền Hạn |
|---|---|---|---|
| **Admin** (`ADMIN`) | `admin` | `admin123` | Quản trị viên – Toàn quyền trên hệ thống (bao gồm demo giả mạo & quản lý user) |
| **SOC Analyst** (`ANALYST`) | `analyst` | `analyst123` | Chuyên viên an ninh – Xem log, thêm log mới lên Blockchain, Verify toàn vẹn |
| **Auditor** (`AUDITOR`) | `auditor` | `auditor123` | Kiểm toán viên – Chỉ đọc, đối chiếu Audit Trail và Verify toàn vẹn |

> **Lưu ý dữ liệu mẫu:** Khi khởi chạy lần đầu với database trống (hoặc chạy `npm run db:seed`), hệ thống tự động tạo sẵn **10 bản ghi log an ninh mạng mẫu** (gồm 9 bản ghi nguyên vẹn và 1 bản ghi mô phỏng bị giả mạo kèm lịch sử verify) để giảng viên có thể kiểm tra ngay mọi nghiệp vụ.

---

## ⚡ 6. Hướng Dẫn Cài Đặt & Chạy Chương Trình

### Yêu Cầu Môi Trường
- **Node.js** `>= 18.x` và `npm`
- **Git**

### Bước 1: Clone Repository & Cài Dependencies
```bash
git clone https://github.com/ngocduy910j-jpg/blockchain-log-system.git
cd blockchain-log-system
npm install
```

### Bước 2: Cấu Hình Biến Môi Trường (Tùy Chọn)
Sao chép file mẫu `.env.example` thành `.env` và điều chỉnh nếu cần (khi deploy lên hosting/VPS nên đổi `JWT_SECRET`):
```bash
cp .env.example .env
```

### Bước 3: Khởi Động Blockchain Node & Deploy Smart Contract
Mở **Terminal 1** để chạy Hardhat Local Blockchain Node:
```bash
npm run node
```

Mở **Terminal 2** để biên dịch và deploy Smart Contract `LogIntegrity.sol`:
```bash
npm run compile
npm run deploy
```
> Sau khi chạy thành công, địa chỉ contract và ABI sẽ được tự động lưu vào `backend/config/deployment.json`.

### Bước 4: Khởi Tạo Cơ Sở Dữ Liệu & Dữ Liệu Mẫu
Bạn có thể chạy script khởi tạo DB & dữ liệu mẫu (khi Hardhat node đang chạy thì hash mẫu sẽ được ghi trực tiếp lên Blockchain):
```bash
npm run db:init
npm run db:seed
```
*(Hoặc bỏ qua bước này nếu muốn server tự động khởi tạo ở bước 5).*

### Bước 5: Khởi Động Backend Server
```bash
npm start
```
Truy cập ứng dụng tại:
- **Đăng nhập:** `http://localhost:3000/login`
- **Dashboard:** `http://localhost:3000/`
- **Danh sách Log:** `http://localhost:3000/logs`
- **Audit Trail & Tài khoản:** `http://localhost:3000/audit`

### Chạy Kiểm Thử Smart Contract
```bash
npm test
```

### Lưu Ý Khi Đưa Lên Hosting (Render / VPS) + Domain
- Frontend sử dụng đường dẫn API tương đối (`/api`), nên hoạt động trực tiếp sau reverse proxy (Render/Nginx/Caddy/Cloudflare) với bất kỳ tên miền HTTP/HTTPS nào.
- Khi deploy lên **Render Free** (sử dụng [render.yaml](render.yaml) và `npm run start:render`), cấu hình thêm `TURSO_DATABASE_URL` và `TURSO_AUTH_TOKEN` để lưu trữ tài khoản đăng ký mới và log vĩnh viễn trên **Turso Cloud SQLite**.
- Nếu chạy trên VPS riêng, cấu hình `.env` (`PORT`, `JWT_SECRET`, `BLOCKCHAIN_RPC`, `PRIVATE_KEY`) và dùng PM2 chạy `npm run node` + `npm start`.

---

## 📁 7. Cấu Trúc Thư Mục Dự Án

```
blockchain-log-system/
├── contracts/
│   └── LogIntegrity.sol           # Smart Contract Solidity lưu & verify hash
├── database/
│   ├── schema.sql                 # Script SQL tạo bảng và index (SQLite)
│   └── seed.sql                   # Script SQL dữ liệu mẫu tham khảo
├── scripts/
│   ├── deploy.js                  # Script deploy Smart Contract lên Blockchain
│   ├── init-db.js                 # Script Node khởi tạo schema & user mặc định
│   ├── seed.js                    # Script Node tạo dữ liệu mẫu & ghi on-chain
│   └── start-render.js            # Script khởi chạy gộp cho Render (Node + Deploy + Web)
├── test/
│   └── LogIntegrity.test.js       # Unit test Smart Contract (Hardhat + Chai)
├── backend/
│   ├── auth.js                    # Module xác thực JWT, hash mật khẩu & RBAC
│   ├── blockchain.js              # Service Ethers.js v6 kết nối Smart Contract
│   ├── database.js                # Module SQLite (better-sqlite3) & truy vấn
│   ├── seedService.js             # Logic dùng chung tạo log mẫu & đồng bộ on-chain
│   ├── utils.js                   # Tính SHA-256 hash & sinh dữ liệu mẫu
│   ├── server.js                  # Express REST API server & phục vụ Frontend
│   └── config/
│       └── deployment.json        # Địa chỉ Contract & ABI sau khi deploy
├── frontend/
│   ├── login.html                 # Trang đăng nhập & tài khoản demo
│   ├── index.html                 # Dashboard thống kê & biểu đồ Chart.js
│   ├── logs.html                  # Quản lý, tìm kiếm, Verify & Giả mạo log
│   ├── detail.html                # Chi tiết log, so sánh hash DB vs Blockchain
│   ├── audit.html                 # Audit Trail, lịch sử Verify & quản lý user
│   ├── css/
│   │   └── style.css              # Design system giao diện Dark Security
│   └── js/
│       └── shared.js              # API client (JWT), RBAC helpers & Sidebar
├── .env.example                   # Mẫu cấu hình biến môi trường
├── .gitignore                     # Loại trừ node_modules, artifacts, DB runtime, .env
├── hardhat.config.js              # Cấu hình mạng Hardhat / Ganache
└── package.json                   # Khai báo dependencies và npm scripts
```

---

## 🔌 8. Danh Sách API Endpoints

| Method | Endpoint | Quyền Truy Cập | Mô Tả |
|---|---|---|---|
| `GET` | `/api/health` | Public | Kiểm tra trạng thái server |
| `GET` | `/api/blockchain/status` | Public | Trạng thái kết nối Blockchain & số block |
| `POST` | `/api/auth/register` | Public | Đăng ký tài khoản mới (`ANALYST` hoặc `AUDITOR`) |
| `POST` | `/api/auth/login` | Public | Đăng nhập, trả về JWT token |
| `GET` | `/api/auth/me` | Authenticated | Thông tin người dùng hiện tại |
| `GET` | `/api/users` | `ADMIN` | Danh sách tài khoản |
| `POST` | `/api/users` | `ADMIN` | Tạo tài khoản mới |
| `PATCH` | `/api/users/:id/toggle` | `ADMIN` | Khóa / mở khóa tài khoản |
| `GET` | `/api/logs` | Authenticated | Danh sách log (tìm kiếm, lọc, phân trang) |
| `GET` | `/api/logs/stats` | Authenticated | Thống kê tổng quan & biểu đồ 7 ngày |
| `GET` | `/api/logs/:id` | Authenticated | Chi tiết log & lịch sử verify |
| `POST` | `/api/logs` | `ADMIN`, `ANALYST` | Tạo log mới, tính SHA-256 & ghi Blockchain |
| `POST` | `/api/logs/:id/verify` | Authenticated | Kiểm tra tính toàn vẹn log với Blockchain |
| `POST` | `/api/logs/:id/tamper` | `ADMIN` | Mô phỏng giả mạo nội dung log trong DB |
| `POST` | `/api/logs/:id/restore` | `ADMIN` | Khôi phục log về trạng thái ban đầu |
| `DELETE` | `/api/logs/:id/simulate-delete` | `ADMIN` | Mô phỏng xóa log khỏi DB |
| `POST` | `/api/logs/seed` | `ADMIN` | Tạo 10 log mẫu & ghi hash lên Blockchain |
| `POST` | `/api/logs/sync-blockchain` | `ADMIN` | Đồng bộ các log Off-Chain lên Blockchain |
| `GET` | `/api/verify/recent` | Authenticated | Lịch sử kiểm tra toàn vẹn gần đây |
| `GET` | `/api/audit` | Authenticated | Nhật ký Audit Trail toàn hệ thống |

---

*Developed for Đồ Án Chuyên Ngành – BlockLog Guard (Blockchain Log Integrity System)*
