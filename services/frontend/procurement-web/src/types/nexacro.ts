export type { NexacroItemInfo } from '../data/nexacroItems';

export interface InventoryItem {
  id: string;
  partNumber: string;
  name: string;
  stockLevel: number;
  minStock: number;
  location: string;
  unit: string;
  unitPrice: number;
}
