import { expect, test, type Page } from '@playwright/test';
import { mkdirSync, readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { OFFICE_PROMPT, design, intentNamed, openTable, project, proposeAndKeep, saved, watchErrors } from './zone';

// Phase 5 gate (PLAN §5) in v2: IES upload → library product → chosen for a zone in the room table's luminaire menu →
// the solver re-fits; JSON / CSV / glTF exports download and the GLB re-loads in three.js (Node) with
// KHR_lights_punctual lights; lit preview toggles in 3D without console errors. Each test works in its own project
// holding a copy of a demo room. (The Check step's full calculation and ledger are gone in v2.)
test.use({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });

const IES_DIR = fileURLToPath(new URL('../../packages/core/test/fixtures/ies/', import.meta.url));
const OUT = fileURLToPath(new URL('../test-results/phase5/', import.meta.url));
const SCREENSHOT = fileURLToPath(new URL('../../docs/screenshots/phase5-calc.png', import.meta.url));
const GLTF_LOADER = pathToFileURL(fileURLToPath(new URL('../../apps/web/node_modules/three/examples/jsm/loaders/GLTFLoader.js', import.meta.url))).href;

async function openAccepted(page: Page, projectName: string, roomLabel: RegExp): Promise<void> {
  await page.goto('/');
  await page.getByRole('button', { name: new RegExp(projectName) }).click();
  await page.getByRole('button', { name: roomLabel }).click();
  await expect(page.getByTestId('plan-canvas')).toBeVisible();
  await proposeAndKeep(page, OFFICE_PROMPT);
}

test('IES upload in the library → chosen for a zone in the luminaire menu → the solver re-fits', async ({ page, request }) => {
  const { roomId } = await project(request, 'Phase5 IES');
  await page.goto('/');
  await page.getByRole('button', { name: /Phase5 IES/ }).click();

  // the project screen hosts the library; upload a real LM-63 file
  const library = page.getByTestId('library');
  await expect(library).toContainText('No project products yet');
  await library.getByTestId('ies-input').setInputFiles(IES_DIR + 'downlight-1995.ies');
  await expect(library.getByTestId('library-row')).toHaveCount(1);
  await expect(library.getByTestId('library-row')).toContainText('6 inch downlight');
  await expect(library.getByTestId('library-row')).toContainText('IES');
  // a file that is not LM-63 type C is refused with the parser's reason
  await library.getByTestId('ies-input').setInputFiles(IES_DIR + 'typeb-2002.ies');
  await expect(library.getByRole('alert')).toContainText('type B');
  await expect(library.getByTestId('library-row')).toHaveCount(1);

  await page.getByRole('button', { name: /204 Open office/ }).click();
  await expect(page.getByTestId('plan-canvas')).toBeVisible();
  await proposeAndKeep(page, OFFICE_PROMPT);

  const label = 'Desk cluster A task';
  await expect.poll(async () => (await design(request, roomId)).intents.map((i) => i.label)).toContain(label);
  const before = (await intentNamed(request, roomId, label))!;
  const count0 = before.fixtures.length;

  // also reachable from the room: the menu's last row opens the library
  const table = await openTable(page);
  const cell = table.locator(`[data-testid="luminaire-cell"][data-intent-id="${before.id}"]`);
  await cell.click();
  const menu = page.getByTestId('luminaire-menu');
  await menu.getByTestId('upload-ies').click();
  const dialog = page.getByRole('dialog', { name: 'Project products' });
  await expect(dialog.getByTestId('library-row')).toHaveCount(1);
  await dialog.getByTestId('library-close').click();
  await expect(dialog).toHaveCount(0);

  const row = table.locator(`[data-testid="table-row"][data-intent-id="${before.id}"]`);
  const row0 = (await row.textContent())!;
  await cell.click();
  await expect(menu).toBeVisible();
  // non-demo project: the library holds exactly the uploaded product, listed first, then the generic stand-in
  const options = menu.getByTestId('luminaire-option');
  await expect(options.filter({ hasText: '6 inch downlight' })).toHaveCount(1);
  await expect(options.first()).toContainText('6 inch downlight');
  await options.filter({ hasText: '6 inch downlight' }).click();
  await expect(cell).toContainText('6 inch downlight');
  await saved(page);
  await expect.poll(async () => (await intentNamed(request, roomId, label))?.product?.agentPicked).toBe(false);
  const after = (await intentNamed(request, roomId, label))!;
  expect(after.product!.product.label).toContain('6 inch downlight');
  expect(after.product!.product.ies).toBeTruthy(); // the photometry travels with the choice (IES estimate path)
  expect(after.fixtures.length).not.toBe(count0);
  // the row follows: quantity and estimate (still labelled an estimate in the table)
  await expect(row).not.toHaveText(row0);
  await expect(row).toContainText(String(after.fixtures.length));
  await expect(table).toContainText('Every value is an estimate');
  console.log(`IES re-fit: ${label} ${count0} → ${after.fixtures.length} fixtures; row "${row0}" → "${await row.textContent()}"`);
  mkdirSync(fileURLToPath(new URL('.', pathToFileURL(SCREENSHOT))), { recursive: true });
  await page.screenshot({ path: SCREENSHOT, fullPage: false });
});

/** The JSON chunk of a GLB. */
function glbJson(buf: Buffer): { extensionsUsed?: string[]; extensions?: { KHR_lights_punctual?: { lights: unknown[] } } } {
  expect(buf.subarray(0, 4).toString('latin1')).toBe('glTF');
  const len = buf.readUInt32LE(12);
  expect(buf.readUInt32LE(16)).toBe(0x4e4f534a); // "JSON"
  return JSON.parse(buf.subarray(20, 20 + len).toString('utf8'));
}

interface LoadedObject {
  name: string;
  isLight?: boolean;
  type: string;
  traverse(cb: (o: LoadedObject) => void): void;
}
type Loader = { parse(data: ArrayBuffer, path: string, onLoad: (g: { scene: LoadedObject }) => void, onError: (e: unknown) => void): void };

test('exports: JSON, CSV and glTF download; the GLB re-loads with GLTFLoader and has KHR_lights_punctual lights', async ({ page, request }) => {
  await project(request, 'Phase5 export');
  await openAccepted(page, 'Phase5 export', /204 Open office/);
  mkdirSync(OUT, { recursive: true });

  const download = async (item: RegExp) => {
    await page.getByTestId('export-button').click();
    const [d] = await Promise.all([page.waitForEvent('download'), page.getByRole('menuitem', { name: item }).click()]);
    const path = OUT + d.suggestedFilename();
    await d.saveAs(path);
    expect(await d.failure()).toBeNull();
    return { name: d.suggestedFilename(), bytes: readFileSync(path) };
  };

  const json = await download(/Design JSON/);
  expect(json.name).toMatch(/\.design\.json$/);
  const doc = JSON.parse(json.bytes.toString('utf8'));
  expect(doc.schemaVersion).toBeGreaterThan(0);
  expect(doc.design.intents.length).toBeGreaterThan(0);
  expect(doc.design.calculation).toBeNull();

  const csv = await download(/Fixture schedule CSV/);
  expect(csv.name).toMatch(/\.schedule\.csv$/);
  const lines = csv.bytes.toString('utf8').replace(/^\uFEFF/, '').trim().split(/\r?\n/);
  expect(lines.length).toBeGreaterThan(1);

  const glb = await download(/glTF \(GLB\)/);
  expect(glb.name).toMatch(/\.glb$/);
  const gltf = glbJson(glb.bytes);
  expect(gltf.extensionsUsed).toContain('KHR_lights_punctual');
  const declared = gltf.extensions?.KHR_lights_punctual?.lights.length ?? 0;
  expect(declared).toBeGreaterThan(0);

  // three.js GLTFLoader in Node (what the three.js editor uses to open it)
  const { GLTFLoader } = (await import(GLTF_LOADER)) as { GLTFLoader: new () => Loader };
  const ab = glb.bytes.buffer.slice(glb.bytes.byteOffset, glb.bytes.byteOffset + glb.bytes.byteLength) as ArrayBuffer;
  const { scene } = await new Promise<{ scene: LoadedObject }>((resolve, reject) => new GLTFLoader().parse(ab, '', resolve, reject));
  const lights: LoadedObject[] = [];
  scene.traverse((o) => {
    if (o.isLight) lights.push(o);
  });
  console.log(`GLB ${glb.bytes.length} bytes: ${declared} KHR_lights_punctual lights, ${lights.length} three.js lights after reload`);
  expect(lights.length).toBe(declared);
  expect(lights.every((l) => l.type === 'SpotLight' || l.type === 'PointLight')).toBe(true);
});

test('lit preview toggles without console errors', async ({ page, request }) => {
  await project(request, 'Phase5 lit');
  const errors = watchErrors(page);
  await openAccepted(page, 'Phase5 lit', /204 Open office/);
  await page.getByTestId('tool-3d').click();
  await expect(page.getByRole('region', { name: '3D view' })).toBeVisible();
  await page.getByRole('button', { name: 'Display', exact: true }).click();
  const toggle = page.getByRole('button', { name: 'Toggle lit preview (preview, not a calculation)' });
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.room3d-note')).toContainText('Preview, not a calculation.');
  await page.getByRole('slider', { name: 'Exposure (EV)' }).fill('1');
  await page.waitForTimeout(300); // a few frames
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  await page.waitForTimeout(300);
  await page.getByTestId('tool-3d').click();
  await expect(page.getByTestId('plan-canvas')).toBeVisible();
  expect(errors).toEqual([]);
});
