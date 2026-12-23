import { iamLog, setLogEnabled, isLogEnabled } from '../src/log';

describe('iamLog', () => {
  const spy = vi.spyOn(console, 'log').mockImplementation(() => {});
  afterEach(() => { spy.mockClear(); setLogEnabled(true); });

  it('prefixes every line with [GameballIAM]', () => {
    iamLog('hello');
    expect(spy).toHaveBeenCalledWith('[GameballIAM] hello');
  });

  it('keeps the switch on the global, so a duplicated copy of this module obeys it too', () => {
    setLogEnabled(false);
    // What a second bundled copy of log.ts would read (the CJS subpath build makes one).
    expect((globalThis as { __gameballIamLogEnabled?: boolean }).__gameballIamLogEnabled).toBe(false);
    setLogEnabled(true);
    expect(isLogEnabled()).toBe(true);
  });

  describe('the default when init was given no debug flag', () => {
    const FLAG = '__gameballIamLogEnabled';
    const host = globalThis as { [FLAG]?: boolean; location?: unknown };
    const realLocation = host.location;

    afterEach(() => {
      if (realLocation === undefined) delete host.location;
      else host.location = realLocation;
    });

    function withHostname(hostname: string) {
      delete host[FLAG];
      host.location = { hostname };
    }

    it("is silent on a customer's site, so visitors never see these lines", () => {
      withHostname('shop.example.com');
      expect(isLogEnabled()).toBe(false);
      iamLog('quiet');
      expect(spy).not.toHaveBeenCalled();
    });

    it('is on against a local development origin', () => {
      withHostname('localhost');
      expect(isLogEnabled()).toBe(true);
      withHostname('127.0.0.1');
      expect(isLogEnabled()).toBe(true);
      withHostname('myshop.local');
      expect(isLogEnabled()).toBe(true);
    });

    it('an explicit setting always wins over the default', () => {
      withHostname('shop.example.com');
      setLogEnabled(true);
      expect(isLogEnabled()).toBe(true);
    });
  });

  it('is silent when disabled', () => {
    setLogEnabled(false);
    iamLog('quiet');
    expect(spy).not.toHaveBeenCalled();
    expect(isLogEnabled()).toBe(false);
  });
});
