import { describe, expect, it } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useReviewList } from './useReviewList';
import { draftOf, emptyNoteDraft } from './noteDraft';
import type { ReviewItem } from './types';

const item = (id: string, route: string, status: ReviewItem['status'], group?: string): ReviewItem => ({
  id,
  route,
  title: id,
  comment: '',
  category: 'GUIDE',
  status,
  group,
  author: 'tester',
  role: 'REQUESTOR',
  createdAt: '2026-01-01',
  updatedAt: '2026-01-01',
});

const items = [item('a', '/x', 'TODO', 'One'), item('b', '/y', 'APPROVED', 'One'), item('c', '/x', 'APPROVED', 'Two')];

describe('useReviewList', () => {
  it('groups all notes and filters by page and status', () => {
    const { result } = renderHook(() => useReviewList(items, '/x'));
    expect(result.current.pageItems.map((i) => i.id)).toEqual(['a', 'c']);
    expect(result.current.groupedItems.map(([g, l]) => [g, l.length])).toEqual([
      ['One', 2],
      ['Two', 1],
    ]);

    act(() => result.current.setScope('page'));
    act(() => result.current.setStatusFilter('APPROVED'));
    expect(result.current.groupedItems.map(([g, l]) => [g, l.map((i) => i.id)])).toEqual([['Two', ['c']]]);
  });

  it('collapses and expands a group', () => {
    const { result } = renderHook(() => useReviewList(items, '/x'));
    act(() => result.current.toggleGroup('One'));
    expect(result.current.collapsedGroups.has('One')).toBe(true);
    act(() => result.current.toggleGroup('One'));
    expect(result.current.collapsedGroups.has('One')).toBe(false);
  });
});

describe('note draft', () => {
  it('starts as an approved guide step and copies a note to edit', () => {
    expect(emptyNoteDraft()).toMatchObject({ editingId: null, category: 'GUIDE', status: 'APPROVED' });
    expect(draftOf(items[0])).toMatchObject({ editingId: 'a', title: 'a', status: 'TODO' });
  });
});
