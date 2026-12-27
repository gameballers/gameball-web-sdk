import { planRelease } from '../../scripts/release-plan.mjs';

const plan = (version: string, published: string[] = []) =>
  planRelease({ tag: `v${version}`, packageVersion: version, published });

describe('planRelease', () => {
  it.each([
    ['1.0.0', ['1.0.0-beta.1'], 'latest', 'v1'],
    ['1.0.1', ['1.0.0'], 'latest', 'v1'],
    ['1.10.0', ['1.9.0'], 'latest', 'v1'],
    ['2.0.0-beta.1', ['1.2.0'], 'beta', ''],
    ['2.0.0', ['1.2.0', '2.0.0-beta.1'], 'latest', 'v2'],
    ['1.2.1', ['1.2.0', '2.0.0'], 'v1-latest', 'v1'],
    ['1.2.1', ['1.2.0', '2.0.0-beta.1'], 'latest', 'v1'],
    ['10.0.0', ['9.0.0'], 'latest', 'v10'],
  ])('%s after %j goes to npm "%s" and live link "%s"', (version, published, npmTag, liveLink) => {
    expect(plan(version, published)).toEqual({ version, npmTag, liveLink });
  });

  it('gives the same answer when a release is run again', () => {
    expect(plan('1.2.0', ['1.1.0', '1.2.0'])).toEqual(plan('1.2.0', ['1.1.0']));
  });

  it('refuses a tag that does not match package.json', () => {
    expect(() => planRelease({ tag: 'v1.2.0', packageVersion: '1.1.0', published: [] })).toThrow(/does not match/);
  });

  it('refuses a version older than the live one', () => {
    expect(() => plan('1.1.5', ['1.2.0'])).toThrow(/1\.2\.0 is already released/);
  });

  it.each(['1.2', '01.2.0', '1.2.0+build', 'latest'])('refuses "%s" as a version', (version) => {
    expect(() => plan(version)).toThrow(/is not a version/);
  });
});
