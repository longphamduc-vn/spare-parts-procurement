# Phân hệ 02: Mua sắm & Báo giá (Procurement & Quotation)

Nhóm API quản lý vòng đời yêu cầu báo giá linh kiện (RFQ), mua hàng định kỳ, mua khẩn cấp và đối soát giá liên nhà máy (Cross-site).

---

### Danh sách API Endpoints

#### 1. `common.seq.ret_request_master_id`
- **Đường dẫn**: `/ems/common/seq/ret_request_master_id.do`
- **Method**: `POST`
- **Response Dataset**:
  - `ds_result`: Trả về `requestMasterId` mới (Khóa chính định danh cho phiên mua sắm/báo giá).
- **Nghiệp vụ**: Bước đầu tiên khi khởi tạo một đợt đăng ký mua hàng mới.

#### 2. `spare_parts.rfq.create_insert`
- **Đường dẫn**: `/ems/spare_parts/rfq/create_insert.do`
- **Method**: `POST`
- **Request Dataset**:
  - `ds_search`: Đẩy danh sách các mã linh kiện thiếu hụt vào phiên yêu cầu báo giá.
- **Nghiệp vụ**: Thêm các hạng mục cần hỏi giá (Pre-RFQ) vào phiên yêu cầu.

#### 3. `spare_parts.estimate_request.list`
- **Đường dẫn**: `/ems/spare_parts/estimate_request/list.do`
- **Method**: `POST`
- **Response Dataset**:
  - `ds_list`: Danh sách yêu cầu dự toán giá (`prvNo`, `estimateRequestDate`, `budgetDept`, `supplier`, `estimateStatus`)
- **Nghiệp vụ**: Theo dõi trạng thái tiến độ báo giá từ các nhà cung cấp theo mã phòng ban ngân sách.

#### 4. `spare_parts.buy_review.list`
- **Đường dẫn**: `/ems/spare_parts/buy_review/list.do`
- **Method**: `POST`
- **Response Datasets**:
  - `ds_list`: Danh sách PRV mua hàng chính (`prvNo`, `prvStatus`, `requestQty`, `unitPrice`, `reqAmount`, `usdUnitPrice`, `reviewerFlag`, `confirmFlag`)
  - `ds_PoRvNo`: Mã số xét duyệt mua sắm (`reviewRequestNo`)
- **Nghiệp vụ**: Màn hình trung tâm (buy-review) để thẩm định giá, kiểm tra ngân sách và phê duyệt đơn mua sắm.

#### 5. `spare_parts.emergency_po.list`
- **Đường dẫn**: `/ems/spare_parts/emergency_po/list.do`
- **Method**: `POST`
- **Response Dataset**:
  - `ds_result`: Danh sách đơn khẩn (`emrgPoType`, `poRequestNo`, `wipEntityName`, `requestQty`, `receivingQty`, `issueQty`)
- **Nghiệp vụ**: Màn hình quản lý mua hàng khẩn cấp (Emergency PO - emergency-PO) khi máy dừng đột xuất cần vật tư gấp.

#### 6. `spare_parts.other_site_po_review.list`
- **Đường dẫn**: `/ems/spare_parts/other_site_po_review/list.do`
- **Method**: `POST`
- **Response Dataset**:
  - `ds_list`: Danh sách so sánh giá giữa các nhà máy (`lowestUnitPriceOrgCode`, `reqSiteUnitPrice`, `poSiteUnitPrice`, `purchaseUnitPrice`)
- **Nghiệp vụ**: Phân tích chênh lệch đơn giá mua sắm giữa các nhà máy (Site Review) để tối ưu hóa chi phí mua chung.

#### 7. `spare_parts.transfer_request.list`
- **Đường dẫn**: `/ems/spare_parts/transfer_request/list.do`
- **Method**: `POST`
- **Response Dataset**:
  - `ds_list`: Danh sách phiếu luân chuyển vật tư nội bộ (`requestNo`, `item`, `requestQty`, `currencyCode`)
- **Nghiệp vụ**: Quản lý việc chuyển kho linh kiện giữa các đơn vị/nhà máy mà không cần mua mới từ bên ngoài.

#### 8. `spare_parts.prv_detail.list`
- **Đường dẫn**: `/ems/spare_parts/prv_detail/list.do`
- **Method**: `POST`
- **Request Datasets**: `ds_search` (cùng bộ lọc với `spare_parts.buy_review.list`, thêm `excelExportFlag=Y`), `ds_ItemInfo`, `ds_PoRvNo`
- **Response Dataset**:
  - `ds_prvNoInfo`: Chi tiết PRV kèm PO (`prvNo`, `workOrder`, `poRequestNo`, `poNo`, `poQty`, `poPrice`, `receivingQty`, `receivingDate`, `deliveryConfirmDate`, `poCancelFlag`, `budgetDept`, `budgetDeptCode`, `vendorName`, `buyer`, `woDesc`)
- **Nghiệp vụ**: Bản đầy đủ của danh sách buy-review (bản xuất Excel). Gọi sau `spare_parts.buy_review.list` với cùng bộ lọc; nguồn trạng thái PO cho việc theo dõi PO (`docs/plans/ems-po-tracking-plan.md`).
