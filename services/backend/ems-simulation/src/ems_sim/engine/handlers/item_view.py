"""Rows of the EMS item screens, built from the simulator's items and stock (the demo page edits
them), with every column the real EMS returns.

Columns come from the captured answers (``catalog/fixtures``); values from the database where it
holds them (item, description, maker, model, UOM, status, on hand, available, target, safety).
What the database does not hold (prices, buyer, lead time, supplier) is a sample value derived
from the item code, so the same item always shows the same value. Flags default to ``N`` and
quantities to ``0``, as EMS answers when nothing is set.
"""

from __future__ import annotations

import hashlib
import json
from functools import cache
from typing import Any

from ems_sim.config import settings
from ems_sim.fdm.routes import qcode_page_url
from ems_sim.models.entities import Inventory, Item

OWN_SITE = "S05"  # the site of the simulated organization (20001)
OTHER_SITES = ("S01", "S02", "S03", "S04", "S06")
LCA_PER_USD = 1306.0
LCB_PER_USD = 6.71
STOP_PO = "StopPO"
SUPPLIERS = (
    "Sample Supplier Co., Ltd",
    "Demo Industrial Trading JSC",
    "Example Parts Vietnam Co., Ltd",
    "Mau Thiet Bi Co., Ltd",
)

# purchasing.item.popup_retrieve ds_List as the real EMS answers it (browser).
POPUP_ITEM_COLS = [
    "uniqueNo", "itemType", "item", "itemDescription", "primaryUomCode", "itemCost", "buyerName",
    "itemStatus", "catalogGroup", "specification", "unificationFlag", "poOwnership", "rebSnFlag",
    "buyItemType", "buyItemTypeCode", "inventoryItemId", "organizationId", "buyerId",
    "onhandQuantity", "availableQuantity", "commonFlag", "chkFlag", "timelyPurchaseDate",
    "onhandQty", "poWaitingQty", "waitRepairQty", "availableTransferQtyAll", "poInterlockFlag",
    "notReceivingQty", "poOptTargetFlag", "orgMaskCnt", "waitRepairFlag", "qltyMgtTargetFlag",
    "poType", "poTypeCode", "itemCategoryCode", "itemCategoryDesc", "itemCatalogGroupId",
    "modelName", "makerName", "isDiscontinuedItem",
]


# --- captured answers: columns, and the stock-status rows as templates ------------------------------


@cache
def fixture_cols(api_id: str, dataset: str) -> tuple[str, ...]:
    path = settings.catalog_dir / "fixtures" / f"{api_id}.json"
    if not path.exists():
        return ()
    data = json.loads(path.read_text(encoding="utf-8-sig"))
    return tuple(data.get("response", {}).get("datasets", {}).get(dataset, {}).get("cols") or ())


@cache
def _stock_templates() -> dict[str, dict[str, str]]:
    """stock-status rows of the capture, by item code: real-looking columns the database lacks."""
    path = settings.catalog_dir / "fixtures" / "spare_parts.stock_status.search.json"
    if not path.exists():
        return {}
    ds = json.loads(path.read_text(encoding="utf-8-sig"))["response"]["datasets"]["ds_result"]
    return {r[0].upper(): dict(zip(ds["cols"], r, strict=False)) for r in ds["rows"] if r}


@cache
def _buyers() -> tuple[tuple[str, str], ...]:
    """(personId, name) of the simulator's employee directory: buyers resolve to real entries."""
    path = settings.catalog_dir / "fixtures" / "common.popup.retrieve_employee.json"
    if not path.exists():
        return (("9000000", "Sample Buyer"),)
    ds = json.loads(path.read_text(encoding="utf-8-sig"))["response"]["datasets"]["ds_List"]
    rows = [dict(zip(ds["cols"], r, strict=False)) for r in ds["rows"]]
    return tuple((r["personId"], r["employeeName"]) for r in rows if r.get("personId")) or (
        ("9000000", "Sample Buyer"),
    )


# --- sample values derived from the item code ------------------------------------------------


def _h(code: str, salt: str) -> int:
    return int(hashlib.sha256(f"{code}:{salt}".encode()).hexdigest()[:8], 16)


def _num(code: str, salt: str, lo: float, hi: float, digits: int = 2) -> float:
    return round(lo + (_h(code, salt) % 10_000) / 10_000 * (hi - lo), digits)


def _fmt(value: float) -> str:
    return f"{value:g}" if value == int(value) else f"{value:.2f}".rstrip("0").rstrip(".")


def blank_row(cols: tuple[str, ...] | list[str]) -> dict[str, str]:
    """Every column as EMS answers when nothing is set: flags N, quantities 0, the rest empty."""
    row = {}
    for c in cols:
        low = c.lower()
        if low.endswith("flag") or low.endswith("flagorg"):
            row[c] = "N"
        elif low.endswith(("qty", "quantity", "qtyorg", "qtyall")):
            row[c] = "0"
        else:
            row[c] = ""
    return row


class ItemFacts:
    """What the screens show about one item: database values and derived sample values."""

    def __init__(self, item: Item, inv: Inventory | None) -> None:
        code = item.id
        tpl = _stock_templates().get(code.upper(), {})
        self.item = item
        self.code = code
        self.org = item.organization_id
        self.inv_id = item.inventory_item_id or ""
        self.description = item.description or ""
        self.maker = item.maker or ""
        self.model = item.model or ""
        self.uom = item.uom or "EA"
        self.status = item.status or "Active"
        self.stop_po = self.status.replace(" ", "").lower() == STOP_PO.lower()
        name = self.description.split(" **", 1)[0].strip()
        self.catalog_group = tpl.get("catalogGroupName") or (f"Q4.{name}" if name else "")
        rest = self.description.split("**", 1)[1].split(", ") if "**" in self.description else []
        self.spec = ", ".join(p for p in rest if ":" in p)

        self.onhand = float(inv.onhand_qty) if inv else 0.0
        self.available = float(inv.available_qty) if inv else 0.0
        self.target = float(inv.target_qty) if inv else 0.0
        self.safety = float(inv.safety_qty) if inv else 0.0
        self.allocated = max(0.0, self.onhand - self.available)

        captured_price = float(tpl.get("unitPriceNew") or 0)
        self.price = captured_price if captured_price > 0 else _num(code, "price", 3, 900)
        self.lead_time = 14 + _h(code, "lead") % 77
        self.min_order = 1 + _h(code, "moq") % 4 if _h(code, "moq?") % 3 == 0 else 1
        self.supplier = tpl.get("supplierName") or SUPPLIERS[_h(code, "sup") % len(SUPPLIERS)]
        self.buyer_id, self.buyer_name = _buyers()[_h(code, "buyer") % len(_buyers())]
        self.fdm_url = qcode_page_url(code)
        self.stock_dept = tpl.get("stockDepartment", "")
        self.month_avg = _num(code, "use", 0, 4, 1)

    # --- per screen ----------------------------------------------------------------------

    def stock_row(self, cols: tuple[str, ...]) -> dict[str, str]:
        """stock-status spare_parts.stock_status.search ds_result."""
        tpl = _stock_templates().get(self.code.upper(), {})
        row = blank_row(cols) | {k: v for k, v in tpl.items() if k in cols and v != ""}
        return row | {
            "itemName": self.code, "organizationId": self.org, "inventoryItemId": self.inv_id,
            "itemDescription": self.description, "itemStatus": self.status, "uomCode": self.uom,
            "maker": self.maker, "model": self.model, "catalogGroupName": self.catalog_group,
            "itemSpec": self.spec, "supplierName": self.supplier,
            "tqUserQty": _fmt(self.target), "tqSafetyStockQty": _fmt(self.safety),
            "onhandQuantity": _fmt(self.onhand), "allocatedQuantity": _fmt(self.allocated),
            "availableQuantity": _fmt(self.available), "unitPriceNew": _fmt(self.price),
            "stockDepartment": self.stock_dept, "redFlag": "Y" if self.stop_po else "N",
            "fdmUrl": self.fdm_url, "fdmFlag": "Y",
        }

    def detail_item_row(self, cols: tuple[str, ...]) -> dict[str, str]:
        """item-detail spare_parts.item_detail.retrieve ds_Item."""
        return blank_row(cols) | {
            "item": self.code, "description": self.description, "uomCode": self.uom,
            "maker": self.maker, "catalogGroup": self.catalog_group, "makerPart": self.model,
            "onhandQuantity": _fmt(self.onhand), "allocatedQuantity": _fmt(self.allocated),
            "availableQuantity": _fmt(self.available), "vendorName": self.supplier,
            "unitPricePo": _fmt(self.price), "unitPriceSp": _fmt(round(self.price * 1.01, 2)),
            "unitPriceSpr": "0", "itemStatus": self.status, "fdmUrl": self.fdm_url,
            "stopPo": "Stop PO (sample)" if self.stop_po else "", "minOrderQty": str(self.min_order),
        }

    def detail_inv_row(self, cols: tuple[str, ...]) -> dict[str, str]:
        """item-detail ds_Inv."""
        return blank_row(cols) | {
            "buyItemType": "Total Management", "priceRegStatus": "Price Registered",
            "targetQty": _fmt(self.target), "logicQty": _fmt(self.target),
            "userQty": _fmt(self.target), "safetyStockQty": _fmt(self.safety),
            "onhandQty": _fmt(self.onhand), "overQty": _fmt(self.onhand - self.target),
            "overFlag": "Y" if self.onhand > self.target else "N",
            "disuseFlag": "Y" if self.stop_po else "N",
            "mtbfDay": _fmt(_num(self.code, "mtbf", 20, 400, 1)),
            "fullLeadTimeNew": str(self.lead_time),
            "optimizedLogicBmQty": _fmt(self.target), "optimizedLogicQty": _fmt(self.target),
            "type": "Current", "userCheckFlag": "Y",
        }

    def detail_summary_row(self, cols: tuple[str, ...]) -> dict[str, str]:
        """item-detail ds_Summary: usage per month and per issue."""
        m = self.month_avg
        return blank_row(cols) | {
            "monthAvgUsage2y": _fmt(m), "monthAvgUsage1y": _fmt(round(m * 1.1, 1)),
            "monthAvgUsage3m": _fmt(round(m * 0.9, 1)), "lastMonthIssueQty": _fmt(round(m)),
            "thisMonthIssueQty": _fmt(_h(self.code, "this") % 3), "onceAvgIssueQty": "1",
            "onceMaxIssueQty": _fmt(max(1, round(m * 2))), "onceMinIssueQty": "1",
        }

    def target_row(self, cols: tuple[str, ...]) -> dict[str, str]:
        """target-stock / target-stock detail stock_management.target_stock.search ds_StockInfomation."""
        t, s = _fmt(self.target), _fmt(self.safety)
        return blank_row(cols) | {
            "item": self.code, "itemDescription": self.description, "model": self.model,
            "maker": self.maker, "itemCost": _fmt(self.price), "onhandQty": _fmt(self.onhand),
            "inventoryQty": _fmt(self.onhand), "targetQty": t, "logicQty": t, "userQty": t,
            "userQtyOrg": t, "optimizedLogicQty": t, "optimizedLogicBmQty": t,
            "safetryStockQty": s, "safetyQty": s, "safetyQtyOrg": s,
            "minOrderQty": str(self.min_order), "fullLeadTime": str(self.lead_time),
            "basisDays": "30", "uom": self.uom, "itemStatus": self.status,
            "disuseFlag": "Y" if self.stop_po else "N", "organizationId": self.org,
            "inventoryItemId": self.inv_id, "orgCode": OWN_SITE, "targetApplyType": "Optimization",
            "targetApplyTypeCode": "OPTIMIZATION", "manager": self.buyer_name,
            "managerId": self.buyer_id, "lastUpdatedBy": "EMS System",
            "privFlag": "N", "chk": "N", "insertFlag": "N",
        }

    def site_prices(self) -> dict[str, float | None]:
        """USD price per site: the own site's, and some other sites a few % apart (or none)."""
        prices: dict[str, float | None] = {OWN_SITE: self.price}
        for site in OTHER_SITES:
            if _h(self.code, f"has:{site}") % 3 == 0:
                prices[site] = None
            else:
                prices[site] = round(self.price * (1 + _num(self.code, site, -0.12, 0.15, 3)), 2)
        return prices

    def price_row(self, cols: tuple[str, ...]) -> dict[str, str]:
        """price-by-site spare_parts.po_price_by_site.list ds_list (USD and two local currencies per site; the lowest other site)."""
        prices = self.site_prices()
        row = blank_row(cols) | {
            "checkEnabled": "Y", "itemType": "Q", "inventoryItemId": self.inv_id,
            "organizationId": self.org, "item": self.code, "itemDesc": self.description,
            "categoryGroup": self.catalog_group, "maker": self.maker, "model": self.model,
            "rate": "1", "usdConOrgPrice": _fmt(self.price), "usdConOrgPriceT": _fmt(self.price),
            "basicPriceRate": "10", "gapInterlockPer": "5", "stdPriceGap": "10",
            "poOptTarget": "N", "orgMaskCnt": "1", "reqAvailFlag": "N",
        }
        for site, usd in prices.items():
            for cur, rate in (("usd", 1.0), ("lca", LCA_PER_USD), ("lcb", LCB_PER_USD)):
                value = "" if usd is None else _fmt(round(usd * rate, 2))
                row[f"{cur}{site}"] = value
                row[f"{cur}{site}T"] = value
        others = {s: p for s, p in prices.items() if s != OWN_SITE and p is not None}
        if others:
            site, low = min(others.items(), key=lambda kv: kv[1])
            row["lowestUnitPrice"] = _fmt(low)
            row["lowestUnitPriceOrgCode"] = site
            row["unitPriceGap"] = _fmt(round((low - self.price) / self.price * 100, 4))
        return {c: row.get(c, "") for c in cols}

    def po_status_row(self, cols: tuple[str, ...]) -> dict[str, str]:
        """purchasing.item_po_status.list ds_Rtn: the purchase interlocks of the item."""
        return blank_row(cols) | {
            "item": self.code, "inventoryItemStatusCode": self.status,
            "unitPriceStatusCode": "UP004", "unitPriceFlag": "N", "buyerId": self.buyer_id,
            "stopPoFlag": "Y" if self.stop_po else "N", "disuseInventoryFlag": "N",
        }

    def popup_row(self, index: int) -> dict[str, Any]:
        """purchasing.item.popup_retrieve ds_List: the item popup (buyer, cost, category)."""
        return blank_row(POPUP_ITEM_COLS) | {
            "uniqueNo": str(index), "itemType": "Q", "item": self.code,
            "itemDescription": self.description, "primaryUomCode": self.uom,
            "itemCost": _fmt(self.price), "buyerName": self.buyer_name, "itemStatus": self.status,
            "catalogGroup": self.catalog_group, "specification": self.spec,
            "buyItemType": "Total Management", "buyItemTypeCode": "N001",
            "inventoryItemId": self.inv_id, "organizationId": self.org, "buyerId": self.buyer_id,
            "onhandQuantity": _fmt(self.onhand), "availableQuantity": _fmt(self.available),
            "onhandQty": _fmt(self.onhand), "orgMaskCnt": "1", "poType": "Standard",
            "poTypeCode": "STANDARD", "itemCategoryDesc": self.catalog_group,
            "modelName": self.model, "makerName": self.maker,
            "poInterlockFlag": "Y" if self.stop_po else "N",
            "isDiscontinuedItem": "Y" if self.stop_po else "N",
        }
