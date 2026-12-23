"""Reading the organisation tree (``models.org``): ancestors, team, department, budget, processes.

``OrgTree`` is an in-memory view of every node and its processes, read once per request: the tree
is small (a few hundred nodes), so walking it in Python beats recursive SQL.
"""

from __future__ import annotations

from collections.abc import Iterable
from dataclasses import dataclass, field

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from procurement_api.models import Org, OrgProcess
from procurement_api.models.org import DEPARTMENT, ORG_LEVELS, PART, PLANT, TEAM


@dataclass(frozen=True)
class Node:
    code: str
    level: str
    parent_code: str | None = None
    ems_code: str | None = None
    budget_code: str | None = None
    is_active: bool = True
    note: str = ""


@dataclass
class OrgTree:
    nodes: dict[str, Node] = field(default_factory=dict)
    #: Process codes of each node that has some; a team's in its order.
    processes: dict[str, list[str]] = field(default_factory=dict)

    def ancestors(self, code: str) -> list[str]:
        """Parent, grandparent, ... (stops on a loop or an unknown code)."""
        out: list[str] = []
        node = self.nodes.get(code)
        while node is not None and node.parent_code and node.parent_code not in out and node.parent_code != code:
            out.append(node.parent_code)
            node = self.nodes.get(node.parent_code)
        return out

    def _up_to(self, code: str, level: str) -> str:
        for c in [code, *self.ancestors(code)]:
            node = self.nodes.get(c)
            if node is not None and node.level == level:
                return c
        return ""

    def team_of(self, code: str) -> str:
        """The TEAM node at or above ``code``; "" when there is none."""
        return self._up_to(code, TEAM)

    def part_of(self, code: str) -> str:
        """The PART node at or above ``code``; "" when there is none."""
        return self._up_to(code, PART)

    def dept_of(self, code: str) -> str:
        return self._up_to(code, DEPARTMENT)

    def plant_of(self, code: str) -> str:
        return self._up_to(code, PLANT)

    def budget_choices(self, code: str) -> set[str]:
        """Budgets a node may spend: itself, a node above it, or any team of its plant."""
        plant = self.plant_of(code)
        teams = {c for c, n in self.nodes.items() if n.level == TEAM and self.plant_of(c) == plant}
        return {code, *self.ancestors(code), *teams}

    def budget_of(self, code: str) -> str:
        """The budget a node spends: the first ``budget_code`` up the tree, else its team's code."""
        for c in [code, *self.ancestors(code)]:
            node = self.nodes.get(c)
            if node is not None and node.budget_code:
                return node.budget_code
        return self.team_of(code)

    def children(self, code: str) -> list[str]:
        return sorted(c for c, n in self.nodes.items() if n.parent_code == code)

    def under(self, code: str) -> list[str]:
        """Every node below ``code`` (not itself)."""
        out: list[str] = []
        todo = self.children(code)
        while todo:
            c = todo.pop()
            if c not in out:
                out.append(c)
                todo.extend(self.children(c))
        return out

    def of_level(self, level: str) -> list[str]:
        return sorted(c for c, n in self.nodes.items() if n.level == level)

    def teams_of_dept(self, dept_code: str) -> frozenset[str]:
        return frozenset(c for c in self.of_level(TEAM) if self.dept_of(c) == dept_code)

    def processes_of(self, code: str) -> list[str]:
        """A team's processes in its order; a part's or unit's in their team's order; a plant's or
        department's: the processes of its teams."""
        node = self.nodes.get(code)
        if node is None:
            return []
        if node.level in ORG_LEVELS[:2]:
            teams = [c for c in self.under(code) if self.nodes[c].level == TEAM]
            return list(dict.fromkeys(p for t in sorted(teams) for p in self.processes.get(t, [])))
        own = self.processes.get(code, [])
        if node.level == TEAM:
            return list(own)
        order = self.processes.get(self.team_of(code), [])
        return sorted(own, key=lambda p: order.index(p) if p in order else len(order))


def node_of(row: Org) -> Node:
    return Node(code=row.code, level=row.level, parent_code=row.parent_code, ems_code=row.ems_code,
                budget_code=row.budget_code, is_active=row.is_active, note=row.note)


def build(rows: Iterable[Org], links: Iterable[OrgProcess]) -> OrgTree:
    tree = OrgTree(nodes={r.code: node_of(r) for r in rows})
    ordered = sorted(links, key=lambda x: (x.org_code, x.sort_order if x.sort_order is not None else 1 << 30,
                                           x.process_code))
    for link in ordered:
        tree.processes.setdefault(link.org_code, []).append(link.process_code)
    return tree


async def load(db: AsyncSession) -> OrgTree:
    rows = (await db.scalars(select(Org))).all()
    links = (await db.scalars(select(OrgProcess))).all()
    return build(rows, links)
