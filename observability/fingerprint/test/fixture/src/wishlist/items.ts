export function handleSave(id: number): void {
  throw new Error(`could not save item ${id}`);
}

export class WishlistStore {
  redeem(id: number): void {
    handleSave(id);
  }
}

export function eachItem(ids: number[], f: (id: number) => void): void {
  ids.forEach((id) => f(id));
}
