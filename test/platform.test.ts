import { platformCode, osTypeFor, resolveLanguage, resolveWidgetLanguage, detectPlatform } from '../src/platform';

describe('platform helpers', () => {
  it('maps platforms to the backend enum and osType', () => {
    expect(platformCode('ios')).toBe(1);
    expect(platformCode('android')).toBe(2);
    expect(platformCode('web')).toBe(3);
    expect(osTypeFor('web')).toBe('Web');
    expect(osTypeFor('ios')).toBe('iOS');
  });
  it('the page language wins over the customer preference, which fills in when the page names none', () => {
    expect(resolveLanguage('en', 'ar')).toBe('en');
    expect(resolveLanguage(undefined, 'ar')).toBe('ar');
    expect(resolveLanguage('english', 'ar')).toBe('ar');
    expect(resolveLanguage('fr', null)).toBe('fr');
    expect(resolveLanguage('fr', 'arabic')).toBe('fr');
    expect(resolveLanguage(undefined, 'arabic')).toBe('en');
    expect(resolveLanguage(undefined, undefined)).toBe('en');
    expect(resolveLanguage('english', '')).toBe('en');
  });
  it('a regional language is its two-letter one for messages, and whole for the widget', () => {
    expect(resolveLanguage('pt-BR', null)).toBe('pt');
    expect(resolveLanguage('pt-BR', 'ar')).toBe('pt');
    expect(resolveLanguage('zh_TW', null)).toBe('zh');
    expect(resolveWidgetLanguage('pt-BR', null)).toBe('pt-BR');
    expect(resolveWidgetLanguage('pt-BR', 'ar')).toBe('pt-BR');
    expect(resolveWidgetLanguage('en', 'ar')).toBe('en');
    expect(resolveWidgetLanguage(undefined, 'ar')).toBe('ar');
    expect(resolveWidgetLanguage('fr', null)).toBe('fr');
    expect(resolveWidgetLanguage('english', null)).toBe('en');
  });
  it('detects the platform from the adapter, defaulting to web', () => {
    expect(detectPlatform()).toBe('web');
    expect(detectPlatform({ platform: () => 'android' })).toBe('android');
  });
});
