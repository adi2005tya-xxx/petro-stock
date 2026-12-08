// Login disabled: every request is treated as the owner.
export const sign = () => '';
export function requireAuth() {
  return (req, _res, next) => { req.user = { id: null, role: 'owner', name: 'Owner' }; next(); };
}
