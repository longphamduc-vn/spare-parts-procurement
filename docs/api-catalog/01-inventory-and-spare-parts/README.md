# Phân hệ 01: Quản lý Kho & Vật tư (Inventory & Spare Parts)

Nhóm API phục vụ tra cứu thông tin tồn kho, số lượng khả dụng, định mức tồn an toàn và hồ sơ thông số kỹ thuật 360° của linh kiện/vật tư.

---

### Danh sách API Endpoints

#### 1. `spare_parts.stock_status.search`
- **Đường dẫn**: `/ems/spare_parts/stock_status/search.do`
- **Method**: `POST`
- **Request Dataset**:
  - `ds_search`: `organizationId`, `itemId`, `commonFlag`, `periodicFlag`, `itemDesc`, `maker`, `stockDept`, `poInterlock`
- **Response Datasets**:
  - `ds_result`: Danh sách tồn kho vật tư (`inventoryItemId`, `item`, `itemDesc`, `onhandQty`, `availableQty`, `safetyStockQty`, `makerPart`, `unitPrice`, `poInterlock`)
  - `ds_ItemInfo`: Thông tin rút gọn vật tư
- **Nghiệp vụ**: Màn hình tìm kiếm tổng thể tồn kho (stock-status). Được hệ thống gọi trước khi quyết định đề xuất mua sắm.

#### 2. `spare_parts.item_detail.retrieve`
- **Đường dẫn**: `/ems/spare_parts/item_detail/retrieve.do`
- **Method**: `POST`
- **Request Dataset**:
  - `ds_Input`: `organizationId`, `inventoryItemId`, `requestCode`, `requestMasterId`
- **Response Datasets**:
  - `ds_Item`: Hồ sơ kỹ thuật (`item`, `description`, `uomCode`, `maker`, `makerPart`, `catalogGroup`, `fdmUrl` - liên kết bản vẽ Windchill PLM)
  - `ds_Inv`: Tồn kho đa chiều (`reviewQty`, `targetQty`, `safetyStockQty`, `userQty`, `poWaitingQty`)
  - `ds_Summary`: Dữ liệu phân tích tiêu hao (`monthAvgUsage2y`, `monthAvgUsage1y`, `monthAvgUsage3m`, `lastMonthIssueQty`, `thisMonthIssueQty`, `onceAvgIssueQty`, `onceMaxIssueQty`)
- **Nghiệp vụ**: Chi tiết linh kiện item-detail. Cung cấp bức tranh toàn cảnh để thẩm định nhu cầu mua sắm.

#### 3. `stock_management.target_stock.get_optimize_info`
- **Đường dẫn**: `/ems/stock_management/target_stock/get_optimize_info.do`
- **Method**: `POST`
- **Request Dataset**:
  - `ds_search`: `organizationId`, `itemId`
- **Response Datasets**:
  - `ds_rtn`: `optimizeFlag`, `optimizedApplyDate`
- **Nghiệp vụ**: Kiểm tra cờ tối ưu hóa định mức tồn kho (Target Stock Optimization Flag).

#### 4. `purchasing.item_po_status.list`
- **Đường dẫn**: `/ems/purchasing/item_po_status/list.do`
- **Method**: `POST`
- **Request Dataset**:
  - `ds_Search`: `inventoryItemId`, `organizationId`
- **Response Datasets**:
  - `ds_Rtn`: `item`, `disuseInventoryFlag`, `agingInterlockFlag`, `unitPriceStatusCode`, `buyerId`
- **Nghiệp vụ**: Popup cảnh báo trạng thái mua hàng, kiểm tra vật tư bị khóa liên kết (Interlock), vật tư tồn đọng lâu năm (Aging).

#### 5. `spare_parts.issue_history.list`
- **Đường dẫn**: `/ems/spare_parts/issue_history/list.do`
- **Method**: `POST`
- **Request Datasets**: `ds_Search` (`organizationId`, `itemCond`, `fromValue`, `toValue` dạng `yyyyMMdd`), `ds_ItemInfo`
- **Response Dataset**:
  - `ds_List`: Từng giao dịch xuất kho (`transactionId`, `partNo`, `issueQty`, `unitPrice`, `amount`, `issueDate`, `emNo`, `wo`, `woType`, `categoryCode`, `woBudgetDeptCode`, `poNo`, `lpnNo`, `woDesc`)
- **Nghiệp vụ**: Lịch sử xuất kho. Đơn giá trên giao dịch là giá thực của PO (nối qua `poNo`); `woDesc` chứa tòa nhà, line, công đoạn, lý do thay thế dạng text tự do.
