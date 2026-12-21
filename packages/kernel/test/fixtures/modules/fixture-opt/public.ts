export interface OptService {
  hello(): string;
}

declare module '@divportal/kernel' {
  interface ModuleServices {
    'fixture.opt': OptService;
  }
}
