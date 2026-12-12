# TachRac — AI phân loại rác tức thì trên trình duyệt

Đồ án 2 — **CSC00004 Nhập môn Công nghệ Thông tin** (Giảng viên: Trần Huy Bân, Bùi Trường Giang), Khoa Công nghệ Thông tin, Trường ĐH Khoa học Tự nhiên, ĐHQG-HCM.

**TachRac** giúp nhận diện và gợi ý phân loại rác tức thì qua **webcam** hoặc **ảnh tải lên**, dành cho học sinh, sinh viên và tích hợp vào các thiết bị tự động hóa. Mọi xử lý chạy **100% cục bộ trên trình duyệt** bằng TensorFlow.js (`0 MB` ảnh gửi lên máy chủ).

## Link website

- **Trang giới thiệu:** https://feurispt2.github.io/tachrac-waste-classifier/
- **Trang quét trực tiếp:** https://feurispt2.github.io/tachrac-waste-classifier/scanner.html
- **Trang hướng dẫn & video minh họa:** https://feurispt2.github.io/tachrac-waste-classifier/guide.html

Mở trên điện thoại: quét mã QR dẫn tới trang chủ hoặc trang máy quét bằng camera điện thoại (chạy qua `https://` của GitHub Pages nên bật được camera trước/sau trực tiếp).

## Cấu trúc 3 trang & 5 phần yêu cầu

- **Trang giới thiệu (`index.html`):**
  1. **Giới thiệu** — tên AI (`TachRac`), công việc phân loại 7 nhóm nhận diện, đối tượng sử dụng, kèm khung demo tương tác & hiệu ứng WebGL (`grain-gradient`, `cursor-spotlight`).
  2. **Hướng dẫn dùng** — đặt từng món rác, khoảng cách tối ưu `20–40 cm`, mẹo ánh sáng & phông nền (`edge-glow`, `counter-rolls`).
  3. **Mục "AI sai khi nào?"** — 3 trường hợp dễ nhầm thực tế nhóm ghi nhận (*ly nhựa dính đồ ăn*, *lon nước bị bóp méo*, *ngược sáng hoặc rác chồng chéo*) kèm lý do dự đoán.
  4. **Thành viên nhóm** — cập nhật phần phân công vai trò và đóng góp của từng thành viên.
- **Trang quét rác (`scanner.html`):**
  5. **Khung dùng thử riêng biệt** — hỗ trợ **Tải ảnh** (kéo thả, chọn từ máy hoặc 7 ảnh mẫu thử nhanh) và **Webcam** (đổi camera trước/sau, chụp & lưu), hiện lớp AI đoán, tỉ lệ %, gợi ý thùng rác theo **7 nhóm** và lưu lịch sử quét bằng Cookie (30 ngày).
- **Trang hướng dẫn chi tiết (`guide.html`):**
  - Trình phát video mô phỏng 4 bước thao tác (có điều chỉnh tốc độ, tua tiến độ, chọn chương) và bảng tra cứu 7 loại rác / thùng chứa tương ứng.

## Mô hình AI (2 phiên bản cải tiến)

- **Phiên bản 1 (Teachable Machine):** Nhóm tự thu ảnh mẫu ban đầu với Teachable Machine (`MobileNetV2 α=0.35`, TensorFlow.js). Khi thử điều kiện ánh sáng khác và vật lạ ngoài trời, model dễ gán nhầm chai nhựa thành `Thủy tinh` hoặc `Nền / Vật lạ`.
- **Phiên bản 2 (`TachRac RealWaste v2`, đang chạy trên web):** Nâng cấp lên `MobileNetV2 α=0.75` (FP16 ~2.95 MB, `label_smoothing=0.08`), gộp dữ liệu **RealWaste** + **Hugging Face** (`omasteam/waste-garbage-management-dataset` cho cả lớp **Pin** và ảnh gia đình) + ảnh nền trống (`Background_Empty`) cùng augmentation giả lập webcam trong [notebooks/train_realwaste_tfjs.ipynb](notebooks/train_realwaste_tfjs.ipynb).
- **Kết hợp khoanh vùng (`COCO-SSD`):** Tự khoanh vùng chai/lọ/hoa quả trên khung hình, chuẩn bị sẵn shader WebGL trong lúc hiển thị màn hình chờ `Đang load model...` để tránh khựng ở lần quét đầu tiên.

### 7 nhóm nhận diện
1. **Nhựa tái chế**
2. **Giấy & Carton**
3. **Thủy tinh**
4. **Kim loại / Vỏ lon**
5. **Rác hữu cơ**
6. **Pin**
7. **Nền / Vật lạ**

## Công cụ AI nhóm đã sử dụng trong đồ án

- **TensorFlow.js & MobileNetV2 / COCO-SSD:** Chạy suy luận phân loại và phát hiện vật thể ngay trên trình duyệt.
- **Google Colab & Teachable Machine:** Huấn luyện và cải tiến mô hình qua 2 phiên bản (v1 → v2).
- **Trợ lý AI viết code (Claude / Gemini):** Hỗ trợ viết mã nguồn giao diện HTML/CSS/React/TypeScript, tối ưu hiển thị trên điện thoại và kịch bản huấn luyện notebook.

## Chạy và kiểm tra trên máy

```bash
npm install
npm run dev              # mở trang ở localhost
npm test                 # chạy unit test (Vitest)
npm run typecheck        # kiểm tra kiểu TypeScript
npm run build            # build bản tĩnh ra thư mục dist/
node scripts/verify-model.mjs   # kiểm tra model TF.js với ảnh mẫu
```

## Deploy tự động lên GitHub Pages

1. Push code lên nhánh `master` (hoặc `main`) của repo công khai.
2. Trong **Settings → Pages**, chọn **Source: GitHub Actions**.
3. Workflow `.github/workflows/deploy.yml` tự động chạy `npm test`, `npm run build` và đăng thư mục `dist/` lên GitHub Pages.

## Bộ thử và kết quả

- **Bảng tự thử & biểu đồ (Google Sheets):** https://docs.google.com/spreadsheets/d/13f4590tKfrjcqYGsKPiXBcTysa9Yix0rQE0I8x08eGg/edit?usp=sharing
- **Thư mục 18 ảnh bộ thử (Google Drive):** https://drive.google.com/drive/folders/1mKLbXXBmvHS5hWEEQ3LVFOa4uwurkDKX
- Bộ thử gồm **18 ảnh lặp lại (36 lượt thử trên 2 phiên bản)**, chia đều 3 loại: 6 bình thường, 6 điều kiện khác, 6 vật lạ.
- Đủ 6 thành viên, mỗi thành viên phụ trách đúng 3 lần ở cả 2 phiên bản và ghi rõ tên trong bảng.
- Kết quả so sánh 2 phiên bản trên cùng bộ thử: **Phiên bản 1 đạt `33,3%` (6/18)** → **Phiên bản 2 đạt `94,4%` (17/18)** (**`+61,1%`**).
