/** While a route is selected, the others fade. */
export function isFaded(routeId: number, selectedId: number | null): boolean {
  return selectedId !== null && routeId !== selectedId;
}
