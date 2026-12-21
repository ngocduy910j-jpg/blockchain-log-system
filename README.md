# BlockLog Guard - Hệ thống bảo vệ toàn vẹn log an ninh mạng bằng Blockchain

Đồ án chuyên ngành: Ứng dụng Blockchain (Solidity Smart Contract) kết hợp hàm băm SHA-256 để lưu vết, kiểm tra tính toàn vẹn và phát hiện chỉnh sửa trái phép đối với log an ninh mạng.

- Demo online: https://levungocduy.io.vn
- Mã nguồn: https://github.com/ngocduy910j-jpg/blockchain-log-system

## 1. Giới thiệu đề tài

Trong quá trình vận hành hệ thống, file log là nguồn dữ liệu quan trọng để theo dõi truy cập và điều tra sự cố. Tuy nhiên, nếu log chỉ lưu ở cơ sở dữ liệu thông thường thì khi máy chủ hoặc DB bị xâm nhập, kẻ tấn công có thể sửa hoặc xóa log để che giấu dấu vết.

Hệ thống giải quyết bài toán này theo hướng:
1. Khi tiếp nhận log mới, backend tính mã băm SHA-256 của nội dung log.
2. Thông tin chi tiết log được lưu vào SQLite/Turso để tìm kiếm, lọc và thống kê.
3. Mã băm SHA-256 được ghi lên Smart Contract (`LogIntegrity.sol`) trên mạng Blockchain để lưu bất biến.
4. Khi kiểm tra toàn vẹn (Verify), hệ thống tính lại SHA-256 từ dữ liệu hiện tại trong DB rồi đối chiếu với hash gốc trên Blockchain để phát hiện log có bị thay đổi hay không.

### Công dụng của hệ thống
- **Bảo toàn bằng chứng an ninh mạng:** Mã băm log được lưu trên Blockchain không thể bị sửa hoặc xóa âm thầm, giúp đảm bảo độ tin cậy khi điều tra sự cố (forensics) và kiểm toán bảo mật.
- **Phát hiện giả mạo tức thì:** Chỉ cần 1 ký tự trong bản ghi log bị thay đổi trong cơ sở dữ liệu, quá trình đối chiếu hash sẽ cảnh báo sai lệch ngay lập tức và hiển thị rõ hai chuỗi hash để đối chứng.
- **Giám sát và kiểm soát truy cập tập trung:** Hỗ trợ theo dõi biến động log theo mức độ nguy hiểm, phân quyền rõ ràng giữa người vận hành (`ANALYST`), kiểm toán viên (`AUDITOR`) và quản trị viên (`ADMIN`), kèm lịch sử Audit Trail cho mọi thao tác.

## 2. Công nghệ sử dụng

- **Frontend:** HTML, CSS, JavaScript, Chart.js
- **Backend:** Node.js, Express.js, JWT (HMAC-SHA256) và `crypto.scrypt`
- **Cơ sở dữ liệu:** SQLite (`better-sqlite3` cho môi trường local, `@libsql/client` / Turso khi chạy online)
- **Blockchain:** Solidity `^0.8.19`, Hardhat, Ethers.js v6
- **Kiểm thử:** Hardhat Toolbox (Mocha, Chai)

## 3. Các chức năng chính

- **Đăng nhập, đăng ký và phân quyền (RBAC):** Chia 3 nhóm quyền (`ADMIN`, `ANALYST`, `AUDITOR`). Người dùng có thể tự đăng ký tài khoản mới (`ANALYST` hoặc `AUDITOR`) tại trang `/login`.
- **Dashboard thống kê:** Tổng hợp số lượng log theo mức độ (`CRITICAL`, `ERROR`, `WARNING`, `INFO`), số log đã ghi On-Chain, số log bị giả mạo và biểu đồ 7 ngày gần nhất.
- **Quản lý và tìm kiếm log:** Xem danh sách phân trang, tìm theo IP/mô tả/loại sự kiện/username, lọc theo cấp độ hoặc trạng thái toàn vẹn, thêm log mới, tự động ghi nhận các sự kiện an ninh thực tế từ chính website (đăng nhập thành công/thất bại, truy cập trái phép 403) và đồng bộ On-Chain.
- **Kiểm tra toàn vẹn (Verify):** Verify từng log hoặc verify hàng loạt, hiển thị đối chiếu trực tiếp hash hiện tại trong DB và hash gốc trên Blockchain, lưu lịch sử kiểm tra.
- **Mô phỏng tấn công và khôi phục (Demo):** Tài khoản Admin có thể mô phỏng sửa/xóa log trong DB để kiểm chứng khả năng phát hiện giả mạo, sau đó khôi phục lại nội dung gốc.
- **Audit Trail và quản lý tài khoản:** Ghi lại lịch sử thao tác hệ thống (`USER_LOGIN`, `USER_REGISTERED`, `LOG_CREATED`, `LOG_VERIFIED`, `LOG_TAMPERED`, `LOG_RESTORED`,...) và cho phép Admin tạo/khóa tài khoản.

## 4. Phân quyền và tài khoản thử nghiệm

| Vai trò | Username | Mật khẩu | Quyền hạn chính |
|---|---|---|---|
| Admin (`ADMIN`) | `admin` | `admin123` | Toàn quyền quản trị, thêm/seed log, đồng bộ On-Chain, mô phỏng giả mạo/khôi phục, quản lý tài khoản |
| SOC Analyst (`ANALYST`) | `analyst` | `analyst123` | Xem Dashboard, xem/tìm kiếm log, thêm log mới lên Blockchain, Verify, xem Audit Trail |
| Auditor (`AUDITOR`) | `auditor` | `auditor123` | Chỉ xem dữ liệu, xem Audit Trail và thực hiện Verify toàn vẹn |

Khi khởi tạo lần đầu trên DB trống, hệ thống tự tạo sẵn 3 tài khoản trên cùng 10 bản ghi log mẫu (9 bản ghi nguyên vẹn và 1 bản ghi mô phỏng bị chỉnh sửa) để tiện kiểm tra ngay.

### Cách sử dụng nhanh trên giao diện Web
1. **Đăng nhập hoặc đăng ký:** Mở `/login` (hoặc https://levungocduy.io.vn), đăng nhập bằng một trong các tài khoản trên hoặc chuyển sang tab **Đăng Ký** để tạo tài khoản mới (`ANALYST` / `AUDITOR`).
2. **Xem tổng quan:** Tại **Dashboard**, theo dõi tổng số log, tỷ lệ theo mức độ (`CRITICAL`, `ERROR`, `WARNING`, `INFO`), số log đã ghi On-Chain và trạng thái kết nối Blockchain.
3. **Thêm log và ghi Blockchain:** Vào **Danh Sách Log** → bấm **Thêm Log** (tài khoản `admin` hoặc `analyst`), điền thông tin sự kiện để hệ thống tự tính SHA-256 và ghi lên Smart Contract.
4. **Kiểm tra toàn vẹn (Verify):** Trong **Danh Sách Log** hoặc trang **Chi tiết log**, bấm **Verify** (hoặc **Verify Tất Cả**) để đối chiếu hash hiện tại trong DB với hash gốc trên Blockchain.
5. **Thử nghiệm phát hiện giả mạo (tài khoản `admin`):** Chọn một log nguyên vẹn → bấm **Giả mạo** để mô phỏng kẻ tấn công sửa nội dung log trong DB → bấm **Verify** để xem hệ thống cảnh báo sai lệch hash → bấm **Khôi phục** để đưa log về nguyên trạng.
6. **Kiểm tra nhật ký hệ thống:** Vào **Audit & Tài Khoản** (`/audit`) để xem toàn bộ lịch sử thao tác (Audit Trail), lịch sử verify và quản lý tài khoản người dùng.

## 5. Cấu trúc thư mục

```text
blockchain-log-system/
├── contracts/
│   └── LogIntegrity.sol       # Smart Contract lưu và đối chiếu hash log
├── database/
│   ├── schema.sql             # Script SQL tạo bảng và index
│   └── seed.sql               # Script SQL dữ liệu mẫu tham khảo
├── scripts/
│   ├── deploy.js              # Deploy Smart Contract lên mạng Blockchain
│   ├── init-db.js             # Khởi tạo schema và tài khoản mặc định
│   ├── seed.js                # Khởi tạo dữ liệu mẫu và ghi hash on-chain
│   └── start-render.js        # Script chạy gộp Hardhat node + deploy + server
├── test/
│   └── LogIntegrity.test.js   # Unit test cho Smart Contract
├── backend/
│   ├── auth.js                # Xử lý JWT, hash mật khẩu và middleware phân quyền
│   ├── blockchain.js          # Kết nối Smart Contract qua Ethers.js
│   ├── database.js            # Kết nối SQLite local / Turso Cloud
│   ├── seedService.js         # Tạo dữ liệu mẫu và đồng bộ log off-chain
│   ├── utils.js               # Tính SHA-256 và sinh dữ liệu mẫu
│   ├── server.js              # Express REST API và serve giao diện
│   └── config/
│       └── deployment.json    # Địa chỉ contract và ABI sau khi deploy
├── frontend/
│   ├── login.html             # Trang đăng nhập và đăng ký
│   ├── index.html             # Trang Dashboard
│   ├── logs.html              # Trang danh sách, verify và mô phỏng giả mạo
│   ├── detail.html            # Trang chi tiết log và so sánh hash
│   ├── audit.html             # Trang Audit Trail và quản lý tài khoản
│   ├── css/style.css
│   └── js/shared.js
├── .env.example
├── hardhat.config.js
├── render.yaml
└── package.json
```

## 6. Hướng dẫn cài đặt và chạy chương trình

Yêu cầu: Node.js `>= 18` (khuyến nghị `20.x`) và npm.

### Bước 1: Clone source và cài thư viện

```bash
git clone https://github.com/ngocduy910j-jpg/blockchain-log-system.git
cd blockchain-log-system
npm install
```

### Bước 2: Cấu hình biến môi trường (nếu cần)

```bash
cp .env.example .env
```

Mặc định không cần sửa `.env` nếu chạy local. Khi triển khai online trên Render hoặc VPS, cấu hình thêm `JWT_SECRET`, `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN` (nếu dùng Turso Cloud SQLite).

### Bước 3: Chạy Blockchain node và deploy Smart Contract

Terminal 1:
```bash
npm run node
```

Terminal 2:
```bash
npm run compile
npm run deploy
```

### Bước 4: Khởi tạo cơ sở dữ liệu và chạy server

```bash
npm run db:init
npm run db:seed
npm start
```

Mở trình duyệt tại `http://localhost:3000/login`.

Nếu chạy trên môi trường 1 tiến trình (như Render), dùng lệnh build `npm install && npm run compile` và lệnh chạy `npm run start:render`.

### Chạy kiểm thử Smart Contract

```bash
npm test
```

## 7. Danh sách API chính

- `GET /api/health` - Kiểm tra trạng thái server
- `GET /api/blockchain/status` - Trạng thái kết nối Blockchain
- `POST /api/auth/register` - Đăng ký tài khoản mới (`ANALYST` / `AUDITOR`)
- `POST /api/auth/login` - Đăng nhập lấy JWT token
- `GET /api/auth/me` - Thông tin user hiện tại
- `GET /api/users`, `POST /api/users`, `PATCH /api/users/:id/toggle` - Quản lý tài khoản (`ADMIN`)
- `GET /api/logs`, `GET /api/logs/stats`, `GET /api/logs/:id` - Truy vấn và thống kê log
- `POST /api/logs` - Tạo log mới và ghi hash lên Blockchain (`ADMIN`, `ANALYST`)
- `POST /api/logs/:id/verify` - Verify toàn vẹn log
- `POST /api/logs/:id/tamper`, `POST /api/logs/:id/restore`, `DELETE /api/logs/:id/simulate-delete` - Mô phỏng tấn công/khôi phục (`ADMIN`)
- `POST /api/logs/seed`, `POST /api/logs/sync-blockchain` - Tạo log mẫu và đồng bộ On-Chain (`ADMIN`)
- `GET /api/verify/recent`, `GET /api/audit` - Lịch sử verify và Audit Trail
