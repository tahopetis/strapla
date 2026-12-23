import type { ImportField } from './types.ts';

/**
 * The declared columns of the recurring-ops data set, shared by both import
 * surfaces (Opening-balance import and Plan-data import) so their templates,
 * parser and planners can never drift apart.
 */
export const RECURRING_OPS_FIELDS: readonly ImportField[] = [
  {
    name: 'code',
    label: 'Code',
    type: 'text',
    required: true,
    description:
      'Unique recurring ops code within the annual plan (for example RO-2027-001). A voided item keeps its code.',
    example: 'RO-2027-001',
  },
  {
    name: 'name',
    label: 'Name',
    type: 'text',
    required: true,
    description: 'Recurring ops item name (for example leased lines or a subscription).',
    example: 'Leased lines 2027',
  },
  {
    name: 'category',
    label: 'Category',
    type: 'text',
    required: false,
    description:
      'Optional spend category name; must match an active category exactly. Leave blank for no category.',
    example: 'Connectivity',
  },
  {
    name: 'owner',
    label: 'Owner',
    type: 'text',
    required: false,
    description: 'Accountable person or role.',
    example: 'Head of IT',
  },
  {
    name: 'opexBudget',
    label: 'Opex budget',
    type: 'number',
    required: true,
    description: 'Opex budget of the recurring ops item for the year, in the smallest currency unit.',
    example: '200000000',
  },
  {
    name: 'carryInOpex',
    label: 'Opex carry-in',
    type: 'number',
    required: false,
    description: 'Opening balance: opex carried into the year; leave blank or 0 for none.',
    example: '40000000',
  },
  {
    name: 'notes',
    label: 'Notes',
    type: 'text',
    required: false,
    description: 'Free notes for the item.',
    example: 'Existing leased line contract.',
  },
];
