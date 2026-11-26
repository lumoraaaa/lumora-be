import type { UserRole } from '../../generated/prisma/enums.js';

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  /** Session behind the current request; absent outside authenticated requests. */
  sessionId?: string;
}
