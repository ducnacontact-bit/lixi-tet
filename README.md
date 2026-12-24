# Lì Xì Tết Fullstack

Web mini game Tết gồm rút lì xì và gieo quẻ, chạy bằng Express. Dùng SQLite khi phát triển cục bộ và [Supabase khi triển khai](SUPABASE.md).

## Chạy local

```powershell
cd C:\Users\sonxi\lixi-tet
npm install
npm run dev
```

Mở `http://localhost:5500`. Trang quản trị ở `http://localhost:5500/admin`.

Tài khoản demo: `admin` / `tet2026`. Có thể đổi bằng biến môi trường `ADMIN_USER`, `ADMIN_PASSWORD`, `SESSION_SECRET`.

## Tính năng

- Khi chạy SQLite, kho lì xì, quẻ và lượt rút nằm trong `lixi-tet.sqlite`.
- Admin chỉnh mệnh giá, lời chúc, tồn kho, nội dung quẻ và trạng thái hoạt động.
- Dashboard thống kê tổng mặt hàng, quẻ, lượt rút, số phong bao còn lại.
- Xuất lịch sử lượt rút thành CSV.
- Frontend không còn dùng `localStorage` cho dữ liệu nghiệp vụ.
- Âm thanh tùy chọn: đặt `tet-bgm.mp3`, `shake.wav` và `lixi-open.wav` vào `public/audio/`; thiếu file vẫn chạy bằng fallback Web Audio cho SFX. MP3 SFX cũng được hỗ trợ nếu đổi đường dẫn trong `app.js`.
