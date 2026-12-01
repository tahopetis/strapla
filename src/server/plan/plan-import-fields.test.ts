import { beforeEach, describe, expect, it, vi } from 'vitest';

const { listCustomFieldDefinitions } = vi.hoisted(() => ({
  listCustomFieldDefinitions: vi.fn(),
}));

vi.mock('@/server/custom-fields/data', () => ({ listCustomFieldDefinitions }));

import { planImportFieldList, type PlanImportDataSetId } from '@/lib/plan-import/field-list';
import { parsePlanImport } from '@/lib/plan-import/parse';
import { buildPlanCsvTemplate } from '@/lib/plan-import/template';
import type { CustomFieldDefinition, CustomFieldEntityType } from '@/domain/custom-fields';
import { listPlanImportRegistryFields, planFieldsFromRegistry } from './plan-import-fields';

const FISCAL_YEAR = 2028;

function definition(overrides: Partial<CustomFieldDefinition> = {}): CustomFieldDefinition {
  return {
    id: 'field-delivery',
    entityType: 'project',
    name: 'Delivery note',
    key: 'deliveryNote',
    type: 'text',
    required: false,
    description: 'How the delivery is staged.',
    example: '',
    position: 0,
    ...overrides,
  };
}

describe('planFieldsFromRegistry', () => {
  it('uses the registry key as the row key and pairs the definition with its id', () => {
    const { columns, fields } = planFieldsFromRegistry('projects', [definition()], FISCAL_YEAR);
    expect(columns[0]).toMatchObject({
      name: 'deliveryNote',
      label: 'Delivery note',
      type: 'text',
      required: false,
      description: 'How the delivery is staged.',
      // A required registry field is checked per row, not per file.
      headerRequired: false,
    });
    expect(columns[0]?.numberRule).toBeUndefined();
    expect(fields[0]?.column).toBe('deliveryNote');
    expect(fields[0]?.label).toBe('Delivery note');
    expect(fields[0]?.definition.id).toBe('field-delivery');
  });

  it('gives a number column the form rule instead of the Rupiah rule', () => {
    const { columns } = planFieldsFromRegistry(
      'annual-programs',
      [definition({ type: 'number' })],
      FISCAL_YEAR,
    );
    expect(columns[0]?.numberRule).toBe('integer');
  });

  it('flattens a multi-line description so the CSV template stays one comment line', () => {
    const { columns } = planFieldsFromRegistry(
      'project-year-allocations',
      [definition({ description: 'First line\nsecond line' })],
      FISCAL_YEAR,
    );
    expect(columns[0]?.description).toBe('First line second line');
  });

  it('supplies a type-appropriate example; the date follows the target year', () => {
    const examples = (['text', 'number', 'date'] as const).map((type) => {
      const { columns } = planFieldsFromRegistry(
        'projects',
        [definition({ type })],
        FISCAL_YEAR,
      );
      return columns[0]?.example;
    });
    for (const example of examples) expect(example ?? '').not.toBe('');
    expect(new Set(examples).size).toBe(3);
    expect(examples[2]).toBe('2028-01-01');
  });

  it('carries the administrator example into the template column', () => {
    const { columns } = planFieldsFromRegistry(
      'projects',
      [definition({ example: 'Open tender' })],
      FISCAL_YEAR,
    );
    expect(columns[0]?.example).toBe('Open tender');
  });

  it('keeps a multi-line example on one template line', () => {
    const { columns } = planFieldsFromRegistry(
      'projects',
      [definition({ example: 'First line\nsecond line' })],
      FISCAL_YEAR,
    );
    expect(columns[0]?.example).toBe('First line second line');
  });

  it('makes a display name that repeats an app-owned header unique instead of rejecting it', () => {
    const { columns, fields } = planFieldsFromRegistry(
      'projects',
      [definition({ id: 'field-owner', name: 'Owner', key: 'owner' })],
      FISCAL_YEAR,
    );
    expect(columns[0]?.label).toBe('Owner (custom field)');
    // The registry key also collides here (the app owns an `owner` column), so
    // the parsed-row key is suffixed; the definition still stores under its id.
    expect(fields[0]?.column).toBe('ownerCustom');
    expect(fields[0]?.definition.id).toBe('field-owner');
    // The merged field list is valid: both columns can coexist.
    expect(() => planImportFieldList('projects', columns)).not.toThrow();
  });

  it('leaves the app-owned columns untouched and appends registry columns in order', () => {
    const { columns } = planFieldsFromRegistry(
      'annual-programs',
      [
        definition({ id: 'cf-a', name: 'Delivery note', key: 'deliveryNote' }),
        definition({ id: 'cf-b', name: 'Review date', key: 'reviewDate', type: 'date' }),
      ],
      FISCAL_YEAR,
    );
    expect(columns.map((column) => column.name)).toEqual(['deliveryNote', 'reviewDate']);
    const merged = planImportFieldList('annual-programs', columns);
    expect(merged.filter((field) => field.owner)).toHaveLength(2);
  });
});

describe('listPlanImportRegistryFields — entity mapping', () => {
  beforeEach(() => {
    listCustomFieldDefinitions.mockReset();
  });

  it('maps each data set to the entity the import creates', async () => {
    const cases = [
      ['strategic-initiatives', 'strategic_initiative'],
      ['annual-programs', 'annual_program'],
      ['projects', 'project'],
      ['project-year-allocations', 'project_year_allocation'],
    ] as const satisfies ReadonlyArray<
      readonly [PlanImportDataSetId, CustomFieldEntityType]
    >;

    for (const [dataSet, entity] of cases) {
      listCustomFieldDefinitions.mockResolvedValueOnce([]);
      await listPlanImportRegistryFields(dataSet, FISCAL_YEAR);
      expect(listCustomFieldDefinitions).toHaveBeenLastCalledWith(entity);
    }
  });

  it('projects the loaded definitions onto the data set columns', async () => {
    listCustomFieldDefinitions.mockResolvedValueOnce([
      definition({ id: 'cf-review', name: 'Review date', key: 'reviewDate', type: 'date' }),
    ]);
    const { columns, fields } = await listPlanImportRegistryFields(
      'project-year-allocations',
      FISCAL_YEAR,
    );
    expect(columns).toHaveLength(1);
    expect(columns[0]).toMatchObject({ name: 'reviewDate', label: 'Review date', type: 'date' });
    expect(fields[0]?.definition.id).toBe('cf-review');
  });
});

describe('registry columns through template and parser (#110)', () => {
  it('round-trips text, number and date values, including a colliding header', async () => {
    const definitions = [
      definition({ id: 'cf-score', name: 'Risk score', key: 'riskScore', type: 'number' }),
      definition({ id: 'cf-review', name: 'Review date', key: 'reviewDate', type: 'date' }),
      definition({ id: 'cf-owner', name: 'Owner', key: 'owner', type: 'text' }),
    ];
    const { columns, fields } = planFieldsFromRegistry('projects', definitions, FISCAL_YEAR);

    const template = buildPlanCsvTemplate({
      dataSet: 'projects',
      fiscalYear: FISCAL_YEAR,
      ownerColumns: columns,
    });
    expect(template).toContain('Owner (custom field)');
    expect(template).toContain('custom-field number');

    // The minimal app-owned required columns, then one value per registry column
    // (a negative custom number is form-valid, and the date is ISO).
    const header = [
      'Code',
      'Name',
      'Start fiscal year',
      'End fiscal year',
      'Full-life allocated budget (Rp)',
      'Intended program code',
      ...columns.map((column) => column.label),
    ].join(',');
    const parsed = await parsePlanImport({
      dataSet: 'projects',
      bytes: `${header}\r\nPRJ-2028-001,Core network,2028,2030,1000,PRG-2028-001,-42,2028-03-31,Board`,
      ownerColumns: columns,
    });
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.rows[0]?.values).toMatchObject({
      code: 'PRJ-2028-001',
      riskScore: -42,
      reviewDate: '2028-03-31',
      ownerCustom: 'Board',
    });
    expect(fields).toHaveLength(3);
  });

  it('does not fail the file when a required registry column is absent from it', async () => {
    listCustomFieldDefinitions.mockResolvedValueOnce([definition({ required: true })]);
    const { columns } = await listPlanImportRegistryFields('annual-programs', FISCAL_YEAR);
    const parsed = await parsePlanImport({
      dataSet: 'annual-programs',
      bytes:
        'Code,Name,Intended strategic initiative code,Capex budget (Rp),Opex budget (Rp)\r\nPRG-2028-001,Platform,SI-01,1000,0',
      ownerColumns: columns,
    });
    expect(parsed.ok).toBe(true);
    if (parsed.ok) expect(parsed.rows[0]?.values.deliveryNote).toBeNull();
  });
});
