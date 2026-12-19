# EBOM – ý kiến review (bản 2)

Ngày: 2026-12-19 12:50

## Đã chốt và thay đổi so với bản 1
Cấu trúc không phân biệt team: mọi EM No cùng công đoạn, mọi team. nhưng công nhập sẽ phải theo công đoạn nhập. Mã thay thế: có thể thay thế cho nhau. Có thể hoãn lớp EBOM theo model sang bước sau - giữ nguyên, bảng item sẽ thêm nhóm hay level gì đó, thêm model production vd: QCAC00001 Diaphragm, Diaphragm Lower Model_D201, ( phần đăng ký rule cũng như vậy)

## 1Phát hiện từ dữ liệu hiện có
EM No là mã: của Machine, Unit, Assembly. Element không liên quan gì đến hệ thống EMS hiện tại, chỉ thêm vào nếu cần chia assembly nhỏ hơn. tất cả Q4 là cùng cấp. Danh mục hàng trong ứng dụng đang hiểu sai và đã loại bỏ trong màn hình cũ - nhưng vẫn có thể lấy dùng api cũ để load category( Qcode trả về không cần thiết - vì nó có thể là mẫu). Nhóm mã thay thế tạo bảng cho chúng, phân tích lại cấu trúc các bảng này như nào hợp lý. Models: dựa theo list đăng ký: có thể chưa đăng ký được ngay ebom- nên có thể đăng ký qcode công đoạn truocs.  EMS xuất kho, đề nghị mua sẽ tự động đưa vào phần đăng ký rule - gợi ý đăng ký rule

## 2Khái niệm
Nhóm các EM No giống nhau, thuộc một công đoạn, trên nhiều line, không phân biệt team. Có người phụ trách (mặc định người tạo). phụ trách theo công đoạn. Loại bắt buộc mới sẽ là category hoặc nhóm người đùng đã dăng ký. EBOM chung: không có trường hợp này. theo các ý kiên trước

## 3Quy trình đăng ký
EM No: 10 ký tự = machine, 12 ký tự = unit, 14 ký tự = assembly, có thể tách nhỏ cho element nhưng vẫn dữ nguyên EM no. ④ EBOM theo model
 như tôi đã thông tin trên, Phần riêng là gì nếu là loại Qcode chung r iêng thì như nhau

## 4Giao diện – menu EBOM, tab Đăng ký
EM No ghép ngầm , xử lý theo tên: machine - unit -assembly. Trường hợp đăng ký nhiều Qcode cho 1 cơ cấu, hoặc đăng ký 1 qcode cho nhiều cơ cấu. sự gợi ý với các cơ cấu tương tự , line tương tự

## 1. Loại bắt buộc gồm nhiều catalog group?
- Chọn: Đồng ý đề xuất

## 2. Mã thay thế nằm cùng dòng, số lượng tính chung?
- Chọn: Đồng ý đề xuất

## 3. Đưa ô "Đã xuất kho 12 tháng qua" vào bản đầu?
- Chọn: Khác (ghi bên dưới)
Hiện tại chưa kiểm tra được sự chính xác khi xuất kho nên cần quản lý về mặt đăng ký ebom trước

## 4. Lớp EBOM theo model: làm ngay hay hoãn?
tôi nghĩ không có gì phức tạp - nên làm đồng bộ
