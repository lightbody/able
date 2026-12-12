import { completeTask } from "./chores/today";
import { WishlistStore, eachItem } from "./wishlist/items";

export function runChores(): void {
  completeTask(1);
}

export function runWishlist(): void {
  new WishlistStore().redeem(2);
}

export function runAnonymous(): void {
  eachItem([3], (id) => {
    throw new Error(`anonymous ${id}`);
  });
}
