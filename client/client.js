/**
 * Caps ordinary Web history pages at 50 messages before they reach the Host.
 *
 * The stock client asks for up to 500 messages on every open and Load earlier
 * page, which makes huge sessions transfer megabytes of records and render
 * hundreds of flows at once. Clamping the request preserves the tail-first
 * paging protocol: the newest messages still load first and Load earlier still
 * walks backwards through the journal. Turn jumps ask for a larger turn window
 * (minMessages 200) and are left untouched, as are requests that are already
 * at or below the budget or carry an invalid window.
 *
 * Plain JS on purpose: this bundle needs only the Runtime Cordis services, no
 * React or build step.
 */
window.__ModuleLoader__.load({
	id: "dsh-history-budget",
	factory: (require) => {
		var module = { exports: {} };

		/** Ordinary history pages ask for 500 messages; 50 keeps huge threads light. */
		const BUDGET_MESSAGES = 50;
		const METHODS = ["follow", "page"];

		const positiveSafeInteger = (value) =>
			typeof value === "number" && Number.isSafeInteger(value) && value > 0;

		/**
		 * Keep ordinary pages within the budget while preserving every other
		 * field, invalid requests, and the larger turn-jump window.
		 */
		function budgetRequest(request) {
			if (request === null || typeof request !== "object" || Array.isArray(request)) return request;
			if (!positiveSafeInteger(request.maxMessages) || request.maxMessages <= BUDGET_MESSAGES) return request;

			const window = request.turnWindow;
			if (window !== undefined) {
				if (window === null || typeof window !== "object" || Array.isArray(window)) return request;
				if (!positiveSafeInteger(window.minMessages) || window.minMessages > BUDGET_MESSAGES) return request;
				if (!positiveSafeInteger(window.minTurns)) return request;
			}

			return { ...request, maxMessages: BUDGET_MESSAGES };
		}

		/**
		 * Wrap a Remote namespace method's accessor so every call budgets its
		 * first argument. The namespace methods are own accessors that return a
		 * fresh function per access and capture the caller context through
		 * `this.ctx`; the wrapper keeps that contract by invoking the original
		 * getter with the current receiver.
		 */
		function wrapMethod(service, method) {
			const original = Object.getOwnPropertyDescriptor(service, method);
			if (!original || typeof original.get !== "function") return () => {};

			const getter = function () {
				const invoke = original.get.call(this);
				if (typeof invoke !== "function") return invoke;
				return (...args) => {
					if (args.length > 0) args[0] = budgetRequest(args[0]);
					return invoke(...args);
				};
			};

			Object.defineProperty(service, method, {
				configurable: true,
				enumerable: original.enumerable,
				get: getter,
			});

			return () => {
				const current = Object.getOwnPropertyDescriptor(service, method);
				if (current?.get !== getter) return;
				Object.defineProperty(service, method, original);
			};
		}

		/**
		 * Install the budget wrapper for the lifetime of the plugin fiber.
		 * @param ctx - the browser plugin context.
		 */
		function apply(ctx) {
			ctx.effect(() => {
				const service = ctx.remote.session;
				const restorers = METHODS.map((method) => wrapMethod(service, method));
				return () => {
					for (const restore of restorers.reverse()) restore();
				};
			}, "dsh-history-budget: page budget");
		}

		module.exports.name = "dsh-history-budget-client";
		module.exports.inject = ["remote", "remote.session"];
		module.exports.apply = apply;
		module.exports.budgetRequest = budgetRequest;
		return module.exports;
	},
});
