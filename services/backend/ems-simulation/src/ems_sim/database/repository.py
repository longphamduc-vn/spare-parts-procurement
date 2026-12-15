"""Simulation database repository handling data persistence and queries."""

from datetime import datetime
from typing import Any

from sqlalchemy import desc, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from ems_sim.models.entities import (
    ApiExecutionLog,
    CommonCode,
    Inventory,
    Item,
    Organization,
    PurchaseRequest,
    User,
    WorkOrder,
    WorkOrderHistory,
)


def _needs_repair(item: Item, seed: dict[str, Any]) -> bool:
    """A seeded item an older seed left wrong: description cut at a comma, maker or model empty,
    inventory item id not a number."""
    seed_desc = seed.get("itemDescription") or ""
    cut = (item.description or "") != seed_desc and seed_desc.startswith(item.description or "\0")
    unfilled = (not item.maker and bool(seed.get("maker"))) or (not item.model and bool(seed.get("model")))
    bad_id = not (item.inventory_item_id or "").isdigit() and bool(seed.get("inventoryItemId"))
    return cut or unfilled or bad_id or len(item.uom or "") > 6


class SimulationRepository:
    """Repository for querying business entities and storing execution audit logs."""

    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    # Organizations & Users
    async def get_organization(self, org_id: str) -> Organization | None:
        result = await self.session.execute(select(Organization).where(Organization.id == org_id))
        return result.scalar_one_or_none()

    async def get_user(self, user_id: str) -> User | None:
        result = await self.session.execute(select(User).where(User.id == user_id))
        return result.scalar_one_or_none()

    async def get_user_by_username(self, username: str) -> User | None:
        """User by login name (EMS ssoId), case-insensitive."""
        result = await self.session.execute(
            select(User).where(func.lower(User.username) == username.lower())
        )
        return result.scalars().first()

    async def list_users(self, organization_id: str | None = None) -> list[User]:
        query = select(User).order_by(User.id)
        if organization_id:
            query = query.where(User.organization_id == organization_id)
        return list((await self.session.execute(query)).scalars())

    # Items & Inventory
    async def get_item(self, item_id: str) -> Item | None:
        result = await self.session.execute(select(Item).where(Item.id == item_id))
        return result.scalar_one_or_none()

    async def search_items(
        self,
        organization_id: str | None = None,
        item_id: str | None = None,
        item_desc: str | None = None,
        maker: str | None = None,
        limit: int = 50,
    ) -> list[Item]:
        query = select(Item)
        if organization_id:
            query = query.where(Item.organization_id == organization_id)
        if item_id:
            query = query.where(Item.id.ilike(f"%{item_id}%"))
        if item_desc:
            query = query.where(Item.description.ilike(f"%{item_desc}%"))
        if maker:
            query = query.where(Item.maker.ilike(f"%{maker}%"))
        query = query.limit(limit)
        result = await self.session.execute(query)
        return list(result.scalars().all())

    async def get_items(self, codes: list[str], organization_id: str | None = None) -> list[Item]:
        """Items with these codes (any case), in the order given; unknown codes are left out."""
        wanted = [c.strip().upper() for c in codes if c and c.strip()]
        if not wanted:
            return []
        query = select(Item).where(func.upper(Item.id).in_(wanted))
        if organization_id:
            query = query.where(Item.organization_id == organization_id)
        found = {it.id.upper(): it for it in (await self.session.execute(query)).scalars().all()}
        return [found[c] for c in dict.fromkeys(wanted) if c in found]

    async def get_items_by_inventory_id(
        self, inventory_item_ids: list[str], organization_id: str | None = None
    ) -> list[Item]:
        ids = [i for i in inventory_item_ids if i]
        if not ids:
            return []
        query = select(Item).where(Item.inventory_item_id.in_(ids))
        if organization_id:
            query = query.where(Item.organization_id == organization_id)
        found = {it.inventory_item_id: it for it in (await self.session.execute(query)).scalars().all()}
        return [found[i] for i in dict.fromkeys(ids) if i in found]

    async def get_inventory(self, item_id: str, organization_id: str) -> Inventory | None:
        query = select(Inventory).where(
            Inventory.item_id == item_id, Inventory.organization_id == organization_id
        )
        result = await self.session.execute(query)
        return result.scalar_one_or_none()

    # Work Orders
    async def get_work_order(self, wip_entity_id: str) -> WorkOrder | None:
        result = await self.session.execute(
            select(WorkOrder).where(WorkOrder.wip_entity_id == wip_entity_id)
        )
        return result.scalar_one_or_none()

    async def get_work_order_history(self, wip_entity_id: str) -> list[WorkOrderHistory]:
        query = (
            select(WorkOrderHistory)
            .where(WorkOrderHistory.wip_entity_id == wip_entity_id)
            .order_by(desc(WorkOrderHistory.created_at))
        )
        result = await self.session.execute(query)
        return list(result.scalars().all())

    # Common Codes
    async def get_common_codes(self, group_name: str) -> list[CommonCode]:
        query = select(CommonCode).where(CommonCode.group_name == group_name)
        result = await self.session.execute(query)
        return list(result.scalars().all())


    # Purchase Requests
    async def get_purchase_request(self, prv_no: str) -> PurchaseRequest | None:
        result = await self.session.execute(
            select(PurchaseRequest).where(PurchaseRequest.prv_no == prv_no)
        )
        return result.scalar_one_or_none()

    async def find_purchase_requests(
        self,
        item_id: str | None = None,
        inventory_item_id: str | None = None,
        organization_id: str | None = None,
        limit: int = 10,
    ) -> list[PurchaseRequest]:
        query = select(PurchaseRequest)
        if organization_id:
            query = query.where(PurchaseRequest.organization_id == organization_id)
        if item_id:
            query = query.where(PurchaseRequest.item_id == item_id)
        if inventory_item_id:
            query = query.where(PurchaseRequest.inventory_item_id == inventory_item_id)
        query = query.order_by(desc(PurchaseRequest.created_at)).limit(limit)
        result = await self.session.execute(query)
        return list(result.scalars().all())

    async def purchase_requests_between(self, organization_id: str, start: datetime, end: datetime) -> list[PurchaseRequest]:
        """PRVs saved from ``start`` to ``end`` (their request date), oldest first."""
        query = (
            select(PurchaseRequest)
            .where(PurchaseRequest.organization_id == organization_id)
            .where(PurchaseRequest.created_at >= start, PurchaseRequest.created_at <= end)
            .order_by(PurchaseRequest.created_at)
        )
        result = await self.session.execute(query)
        return list(result.scalars().all())

    async def save_purchase_request(self, req: PurchaseRequest) -> None:
        existing = await self.get_purchase_request(req.prv_no)
        if existing:
            existing.item_id = req.item_id
            existing.inventory_item_id = req.inventory_item_id
            existing.organization_id = req.organization_id
            existing.request_qty = req.request_qty
            existing.unit_price = req.unit_price
            existing.req_amount = req.req_amount
            existing.requestor_id = req.requestor_id
            existing.requestor_name = req.requestor_name
            existing.prv_status = req.prv_status
            existing.confirm_flag = req.confirm_flag
            existing.data_payload = req.data_payload
        else:
            self.session.add(req)
        await self.session.commit()


    # Execution Logs
    async def log_execution(self, log_entry: ApiExecutionLog) -> None:
        self.session.add(log_entry)
        await self.session.commit()

    async def get_recent_logs(self, limit: int = 50) -> list[ApiExecutionLog]:
        query = (
            select(ApiExecutionLog).order_by(desc(ApiExecutionLog.request_timestamp)).limit(limit)
        )
        result = await self.session.execute(query)
        return list(result.scalars().all())

    # Seeding
    async def seed_data(self, seed: dict[str, Any]) -> None:
        # Organizations
        for org in seed.get("organizations", []):
            existing = await self.get_organization(org["id"])
            if not existing:
                self.session.add(
                    Organization(
                        id=org["id"],
                        code=org.get("code", "S05"),
                        name=org.get("name", ""),
                        description=org.get("description", ""),
                    )
                )

        # Users
        for u in seed.get("users", []):
            existing_user = await self.get_user(u["id"])
            if not existing_user:
                self.session.add(
                    User(
                        id=u["id"],
                        username=u.get("username", "user"),
                        name=u.get("name", "Name"),
                        language=u.get("language", "EN"),
                        organization_id=u.get("organizationId", "20001"),
                    )
                )

        # Items & default Inventory
        for it in seed.get("items", []):
            existing_it = await self.get_item(it["item"])
            if not existing_it:
                self.session.add(
                    Item(
                        id=it["item"],
                        inventory_item_id=it.get("inventoryItemId"),
                        organization_id=it.get("organizationId", "20001"),
                        description=it.get("itemDescription"),
                        maker=it.get("maker"),
                        model=it.get("model"),
                        uom=it.get("uom", "EA"),
                        status=it.get("status", "Active"),
                    )
                )
                stock = it.get("stock") or {}
                self.session.add(
                    Inventory(
                        item_id=it["item"],
                        organization_id=it.get("organizationId", "20001"),
                        onhand_qty=float(stock.get("onhand", 10)),
                        available_qty=float(stock.get("available", 10)),
                        target_qty=float(stock.get("target", 5)),
                        safety_qty=float(stock.get("safety", 2)),
                    )
                )
            elif _needs_repair(existing_it, it):
                # Seeded before 2026-12-10, when the description was cut at each comma and the
                # rest moved into the next columns (maker held a spec, uom the maker), or before
                # maker and model were filled in the seed: repair it.
                existing_it.inventory_item_id = it.get("inventoryItemId")
                existing_it.description = it.get("itemDescription")
                existing_it.maker = it.get("maker")
                existing_it.model = it.get("model")
                existing_it.uom = it.get("uom", "EA")
                existing_it.status = it.get("status", "Active")

        # WIP Entities
        for w in seed.get("wip_entities", []):
            existing_wip = await self.get_work_order(w["wipEntityId"])
            if not existing_wip:
                self.session.add(
                    WorkOrder(
                        wip_entity_id=w["wipEntityId"],
                        wip_entity_name=w.get("wipEntityName", f"WO-{w['wipEntityId']}"),
                        organization_id=w.get("organizationId", "20001"),
                        work_order_type=w.get("workOrderType", "BM"),
                        work_order_type_desc=w.get("workOrderTypeDesc", "Breakdown Maintenance"),
                        status=w.get("status", "Released"),
                    )
                )

        await self.session.commit()
