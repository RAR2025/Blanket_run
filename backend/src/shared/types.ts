export const roles = ['ORG_ADMIN','REQUEST_MANAGER','INVENTORY_MANAGER','VOLUNTEER','DELIVERY_COORDINATOR','PLATFORM_ADMIN'] as const;
export type Role = typeof roles[number];
export type Principal = { userId: string; organisationId?: string; role: Role; organisationType?: 'ENTITY_A'|'ENTITY_B' };
export type RecordItem = Record<string, unknown> & { pk: string; sk: string; entity: string; createdAt?: string; updatedAt?: string };
