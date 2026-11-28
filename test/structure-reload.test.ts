import { describe, expect, it } from 'vitest';
import { LoxoneClient } from '../src/LoxoneClient.js';
import { NoopLogger } from '../src/logging/Logger.js';
import { FileMessage } from '../src/protocol/messages/FileMessage.js';
import { TextMessage } from '../src/protocol/messages/TextMessage.js';
import { StructureModel } from '../src/structure/StructureModel.js';
import type { LoxoneStructureFile } from '../src/structure/types.js';

const structure = (lastModified: string, lampName: string): LoxoneStructureFile => ({
  lastModified,
  msInfo: { serialNr: '504F94A0', msName: 'Home', miniserverType: 2 },
  globalStates: {},
  rooms: { room1: { uuid: 'room1', name: 'Woonkamer' } },
  cats: {},
  controls: {
    '0f869a02-0367-3105-ffffb2f8baf0a3e6': {
      name: lampName,
      type: 'Switch',
      uuidAction: '0f869a02-0367-3105-ffffb2f8baf0a3e6',
      room: 'room1',
      states: { active: '11111111-1111-1111-1111111111111111' },
    },
  },
});

/** A client whose connection answers the version command and the structure file, counting file loads. */
function clientWith(version: string | Error, file: LoxoneStructureFile) {
  const client = new LoxoneClient('ms.local', 'user', 'pass', { logger: new NoopLogger() });
  let loads = 0;
  const internals = client as unknown as {
    connection: unknown;
    _structure: StructureModel;
    refreshStructureIfChanged(): Promise<boolean>;
  };
  internals.connection = {
    sendCommand: (command: string) =>
      version instanceof Error
        ? Promise.reject(version)
        : Promise.resolve(new TextMessage(JSON.stringify({ LL: { control: command, code: '200', value: version } }))),
    sendFileCommand: (name: string) => {
      loads++;
      return Promise.resolve(new FileMessage(name, JSON.stringify(file), false));
    },
  };
  internals._structure = StructureModel.parse(structure('2026-11-28 10:00:00', 'D03 Smartactor'));
  return { client, internals, loads: () => loads };
}

describe('structure reload on reconnect', () => {
  it('keeps the loaded structure when the Miniserver has the same one', async () => {
    const { internals, loads } = clientWith('2026-11-28 10:00:00', structure('2026-11-28 10:00:00', 'D03 Smartactor'));
    expect(await internals.refreshStructureIfChanged()).toBe(false);
    expect(loads()).toBe(0);
  });

  it('reloads it after a save in Loxone Config: renamed controls come through', async () => {
    const { client, internals, loads } = clientWith('2026-11-28 16:31:33', structure('2026-11-28 16:31:33', 'Trimless spots'));
    expect(await internals.refreshStructureIfChanged()).toBe(true);
    expect(loads()).toBe(1);
    expect(client.structure?.lastModified).toBe('2026-11-28 16:31:33');
    expect([...client.items()].map((item) => item.name)).toEqual(['Trimless spots']);
  });

  it('reloads it when the version cannot be read', async () => {
    const { internals, loads } = clientWith(new Error('timeout'), structure('2026-11-28 16:31:33', 'Trimless spots'));
    expect(await internals.refreshStructureIfChanged()).toBe(true);
    expect(loads()).toBe(1);
  });
});
