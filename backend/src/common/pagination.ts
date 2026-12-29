import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, Matches } from 'class-validator';
import { invalid } from './errors';
import { Text, Whole } from './validation/fields';

export class ListQueryDto {
  @Whole({ optional: true, min: 1, max: 100_000 })
  page = 1;

  @Whole({ optional: true, min: 1, max: 100 })
  pageSize = 25;

  @Text({ optional: true, max: 80 })
  search?: string | null;

  @ApiPropertyOptional({ example: 'name:asc' })
  @IsOptional()
  @Matches(/^[a-zA-Z]+:(asc|desc)$/, { message: 'Sort must look like name:asc.' })
  sort?: string;
}

export interface Page<T> {
  data: T[];
  meta: { page: number; pageSize: number; total: number; totalPages: number };
}

type Direction = 'asc' | 'desc';

/** Turns `name:asc` into a Prisma orderBy, accepting only the listed columns. Ties break on id so pages never overlap. */
export function orderBy<T>(sort: string | undefined, allowed: Record<string, (dir: Direction) => T>, fallback: string): T[] {
  const [key, dir] = (sort ?? fallback).split(':') as [string, Direction];
  const build = Object.hasOwn(allowed, key) ? allowed[key] : undefined;
  if (!build) throw invalid(`This list can't be sorted by "${key}".`);
  return [build(dir), { id: 'asc' } as T];
}

export async function paginate<T>(q: ListQueryDto, find: (args: { skip: number; take: number }) => Promise<T[]>, count: () => Promise<number>): Promise<Page<T>> {
  const [data, total] = await Promise.all([find({ skip: (q.page - 1) * q.pageSize, take: q.pageSize }), count()]);
  return { data, meta: { page: q.page, pageSize: q.pageSize, total, totalPages: Math.max(1, Math.ceil(total / q.pageSize)) } };
}

export const contains = (search: string) => ({ contains: search, mode: 'insensitive' as const });
