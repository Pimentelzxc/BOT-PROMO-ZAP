import { AppError } from './domain.js';
export function dbCheck<T>(result: { data: T; error: any }): T {
  if (result.error) {
    if (result.error.code === 'P0001') throw new AppError(422, result.error.message);
    if (['42P01', 'PGRST202', 'PGRST205'].includes(result.error.code))
      throw new AppError(
        503,
        'Aplique as migrations pendentes, incluindo 202612060004_v1_operations.sql, no Supabase.',
      );
    throw new AppError(503, 'Falha ao acessar o banco. Confira conexão, permissões e migrations.');
  }
  return result.data;
}
