export function handleSave(id: number): void {
  throw new Error(`could not save task ${id}`);
}

export function completeTask(id: number): void {
  handleSave(id);
}
