# Chuyển Lộc Đầu Xuân sang Supabase

Ứng dụng dùng Postgres qua Supabase REST RPC. Giữ đăng nhập Google và Facebook hiện tại. Chỉ máy chủ Express được dùng khóa bí mật.

1. Các bảng `public.FortuneSlip`, `public.LixiPrize`, `public.UserActivity` và `public._prisma_migrations` thuộc ứng dụng Prisma đang có. Ứng dụng Express này dùng schema riêng `lixi` để không sửa hoặc trộn dữ liệu các bảng đó.
2. Trong Supabase SQL Editor của đúng dự án, chạy toàn bộ tệp [supabase.sql](supabase.sql) một lần. Tệp tạo schema riêng `lixi` và hàm `public.lixi_api`. Nếu schema hoặc hàm đã tồn tại, dừng và kiểm tra trước khi tiếp tục. Không xóa schema cũ.
3. Điền SUPABASE_URL và SUPABASE_SECRET_KEY vào .env trên máy chủ. Dùng khóa Secret mới ở Settings → API Keys. Kiểm tra SESSION_SECRET và ADMIN_PASSWORD đã có giá trị riêng. Giữ DB_DRIVER=sqlite trong lúc chuẩn bị.
4. Chạy `npm run db:check`. Khi sẵn sàng chuyển, dừng máy chủ SQLite để không có lượt mới phát sinh, sao lưu `lixi-tet.sqlite` ở ngoài thư mục dự án rồi chạy `npm run db:import` từ thư mục gốc. Công cụ đọc SQLite, nhập trong một giao dịch và đối chiếu số bản ghi. Bảng đích có dữ liệu sẽ khiến giao dịch nhập bị hủy.
5. Sau khi số liệu khớp, đặt DB_DRIVER=supabase rồi chạy npm run dev. Đăng nhập lại và kiểm tra kho, quẻ, lịch sử trong Admin. Phiên cũ trong bộ nhớ không được chuyển. Không rút thử bằng kho thật.
6. Trên Vercel, đặt DB_DRIVER=supabase cùng các biến bí mật và cấu hình OAuth tương ứng. Đặt DEV_MOCK_OAUTH=false. Dùng URL HTTPS của website cho GOOGLE_CALLBACK_URL và FACEBOOK_CALLBACK_URL với đường dẫn /auth/callback/google và /auth/callback/facebook. Đồng bộ URL với cấu hình nhà cung cấp. Không chạy lệnh nhập trong build.
7. Giữ bản SQLite gốc để đối chiếu. Sau khi đã phát sinh dữ liệu trên Supabase, bản SQLite không tự đồng bộ. Không đổi lại SQLite nếu chưa đối chiếu các lượt mới.

Khóa Supabase chỉ dùng ở phía máy chủ. Không đưa vào Git, mã trình duyệt hoặc các biến công khai. Chỉ dùng dự án thử riêng khi kiểm thử ghi hoặc xóa dữ liệu.
