// eslint-disable-next-line @typescript-eslint/no-unused-vars
namespace OSFramework.Maps.Configuration {
	export abstract class AbstractConfiguration implements IConfiguration {
		constructor(config: unknown) {
			const _localConfig = config as unknown[];
			let key;
			for (key in _localConfig) {
				// Skip keys that would tamper with the configuration's prototype chain (prototype pollution),
				// or shadow the hasOwnProperty method that changeProperty relies on.
				if (
					key === '__proto__' ||
					key === 'constructor' ||
					key === 'prototype' ||
					key === 'hasOwnProperty'
				) {
					continue;
				}
				if (_localConfig[key] !== undefined) {
					this[key] = _localConfig[key];
				}
			}
		}

		public abstract getProviderConfig(): unknown;
	}
}
