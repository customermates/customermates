export function isReadableRecordType(type: { permittedActions: readonly string[] }): boolean {
  return type.permittedActions.some((action) => action === "readOwn" || action === "readAll");
}
