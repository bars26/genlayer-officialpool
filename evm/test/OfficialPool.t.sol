// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Test} from "forge-std/Test.sol";
import {Deployers} from "v4-core/test/utils/Deployers.sol";
import {MockERC20} from "solmate/src/test/utils/mocks/MockERC20.sol";
import {IHooks} from "v4-core/src/interfaces/IHooks.sol";
import {IPoolManager} from "v4-core/src/interfaces/IPoolManager.sol";
import {Hooks} from "v4-core/src/libraries/Hooks.sol";
import {CustomRevert} from "v4-core/src/libraries/CustomRevert.sol";
import {PoolKey} from "v4-core/src/types/PoolKey.sol";
import {Currency} from "v4-core/src/types/Currency.sol";
import {OfficialRegistry} from "../src/OfficialRegistry.sol";
import {OfficialPoolHook} from "../src/OfficialPoolHook.sol";
import {DemoToken} from "../src/DemoToken.sol";

contract OfficialPoolTest is Test, Deployers {
    OfficialRegistry registry;
    OfficialPoolHook hook;
    address relayer = makeAddr("relayer");
    MockERC20 base; // the base asset (USDC in the demo)
    MockERC20 lumen; // the token the project's site presents
    MockERC20 fake; // never listed
    PoolKey pool; // base / lumen
    uint64 seq;
    uint64 constant DAY = 1 days;

    function setUp() public {
        vm.warp(1_765_000_000);
        deployFreshManagerAndRouters();
        base = MockERC20(Currency.unwrap(deployMintAndApproveCurrency()));
        lumen = MockERC20(Currency.unwrap(deployMintAndApproveCurrency()));
        fake = MockERC20(Currency.unwrap(deployMintAndApproveCurrency()));
        registry = new OfficialRegistry(relayer, "0xPoolGateOnStudio");
        uint160 flags = uint160(Hooks.BEFORE_INITIALIZE_FLAG | Hooks.BEFORE_ADD_LIQUIDITY_FLAG | Hooks.BEFORE_SWAP_FLAG);
        address at = address(flags | (uint160(0x4444) << 144));
        deployCodeTo("OfficialPoolHook.sol:OfficialPoolHook", abi.encode(manager, registry, address(base)), at);
        hook = OfficialPoolHook(at);
        pool = _key(address(base), address(lumen));
    }

    // --- helpers -------------------------------------------------------------------------------------------------

    function _key(address a, address b) internal view returns (PoolKey memory) {
        (address c0, address c1) = a < b ? (a, b) : (b, a);
        return PoolKey(Currency.wrap(c0), Currency.wrap(c1), 3000, 60, IHooks(address(hook)));
    }

    function _order(address token, OfficialRegistry.Kind kind, uint64 expires, string memory symbol)
        internal
        returns (bool)
    {
        vm.prank(relayer);
        return registry.applyOrder(seq++, token, kind, expires, "lumen.example.org", symbol);
    }

    function _list(address token) internal {
        assertTrue(_order(token, OfficialRegistry.Kind.LIST, uint64(block.timestamp + 30 * DAY), "TEST"));
    }

    function _wrapped(bytes4 hookSelector, bytes memory reason) internal view returns (bytes memory) {
        return abi.encodeWithSelector(
            CustomRevert.WrappedError.selector,
            address(hook),
            hookSelector,
            reason,
            abi.encodeWithSelector(Hooks.HookCallFailed.selector)
        );
    }

    function _buysLumen() internal view returns (bool zeroForOne) {
        return Currency.unwrap(pool.currency1) == address(lumen); // pay currency0 (base), receive currency1 (lumen)
    }

    function _open() internal {
        _list(address(lumen));
        manager.initialize(pool, SQRT_PRICE_1_1);
        modifyLiquidityRouter.modifyLiquidity(pool, LIQUIDITY_PARAMS, ZERO_BYTES);
    }

    // --- registry ------------------------------------------------------------------------------------------------

    function test_onlyTheRelayerAppliesOrders() public {
        vm.expectRevert(OfficialRegistry.NotRelayer.selector);
        registry.applyOrder(0, address(lumen), OfficialRegistry.Kind.LIST, 1, "lumen.example.org", "TEST");
    }

    function test_ordersArriveInSequence() public {
        vm.prank(relayer);
        vm.expectRevert(abi.encodeWithSelector(OfficialRegistry.OutOfOrder.selector, 0));
        registry.applyOrder(1, address(lumen), OfficialRegistry.Kind.LIST, 1, "lumen.example.org", "TEST");
        _list(address(lumen));
        vm.prank(relayer);
        vm.expectRevert(abi.encodeWithSelector(OfficialRegistry.OutOfOrder.selector, 1));
        registry.applyOrder(0, address(lumen), OfficialRegistry.Kind.DELIST, 0, "lumen.example.org", "TEST");
    }

    function test_aListWhoseSymbolDiffersIsRefusedAndTheSequenceMovesOn() public {
        assertFalse(_order(address(lumen), OfficialRegistry.Kind.LIST, uint64(block.timestamp + DAY), "LUMEN"));
        assertEq(registry.refused(0), "on-chain symbol differs");
        assertEq(uint8(registry.status(address(lumen))), uint8(OfficialRegistry.Status.NONE));
        assertEq(registry.nextSeq(), 1);
        _list(address(lumen));
        assertTrue(registry.tradable(address(lumen)));
    }

    function test_aListOfAnAddressWithoutCodeIsRefused() public {
        assertFalse(_order(makeAddr("eoa"), OfficialRegistry.Kind.LIST, uint64(block.timestamp + DAY), "TEST"));
        assertEq(registry.refused(0), "no contract at this address");
    }

    function test_refreshAndDelistNeedAListing() public {
        assertFalse(_order(address(lumen), OfficialRegistry.Kind.REFRESH, uint64(block.timestamp + DAY), "TEST"));
        assertFalse(_order(address(lumen), OfficialRegistry.Kind.DELIST, 0, "TEST"));
        _list(address(lumen));
        assertFalse(_order(address(lumen), OfficialRegistry.Kind.REFRESH, uint64(block.timestamp + DAY), "TEST"));
        assertEq(registry.refused(3), "not newer");
        assertTrue(_order(address(lumen), OfficialRegistry.Kind.REFRESH, uint64(block.timestamp + 40 * DAY), "TEST"));
        assertTrue(_order(address(lumen), OfficialRegistry.Kind.DELIST, 0, "TEST"));
        assertFalse(registry.tradable(address(lumen)));
        _list(address(lumen)); // the site confirms it again: listed again
        assertTrue(registry.tradable(address(lumen)));
    }

    function test_theGateIsNamedOnce() public {
        OfficialRegistry r = new OfficialRegistry(relayer, "");
        vm.expectRevert(OfficialRegistry.NotRelayer.selector);
        r.setGate("0xabc");
        vm.prank(relayer);
        r.setGate("0xabc");
        assertEq(r.gate(), "0xabc");
        vm.prank(relayer);
        vm.expectRevert(OfficialRegistry.GateAlreadySet.selector);
        r.setGate("0xdef");
    }

    function test_theOrderHashIsSha256OfTheSameTextPoolGateHashes() public view {
        // The same text and hash are asserted in tests/direct/test_pool_gate.py.
        string memory text = registry.canonical(
            7,
            0x1a29Bc6838Ed205ed29546afd9318c3FA5A66868,
            OfficialRegistry.Kind.LIST,
            1767225600,
            "lumen.example.org",
            "LUMEN"
        );
        assertEq(text, "7|0x1a29bc6838ed205ed29546afd9318c3fa5a66868|LIST|1767225600|lumen.example.org|LUMEN");
        assertEq(sha256(bytes(text)), 0x47edcf81a47f2e4bba011ab364f333018ddbe7f24c91be0985101b68f4333447);
    }

    function test_appliedOrdersStoreTheirHash() public {
        _list(address(lumen));
        string memory text = registry.canonical(
            0, address(lumen), OfficialRegistry.Kind.LIST, uint64(block.timestamp + 30 * DAY), "lumen.example.org", "TEST"
        );
        assertEq(registry.orderHash(0), sha256(bytes(text)));
    }

    // --- hook: creating pools ------------------------------------------------------------------------------------

    function test_aListedTokenGetsAPool() public {
        _open();
        assertEq(hook.canCreate(address(base), address(lumen)), "");
    }

    function test_anUnlistedTokenCannotGetAPool() public {
        PoolKey memory k = _key(address(base), address(fake));
        vm.expectRevert(
            _wrapped(IHooks.beforeInitialize.selector, abi.encodeWithSelector(OfficialPoolHook.NotListed.selector, fake))
        );
        manager.initialize(k, SQRT_PRICE_1_1);
        assertEq(hook.canCreate(address(base), address(fake)), "not listed by PoolGate");
    }

    function test_twoBaseCurrenciesAreNotAnOfficialPool() public {
        PoolKey memory k = _key(address(0), address(base));
        vm.expectRevert(_wrapped(IHooks.beforeInitialize.selector, abi.encodeWithSelector(OfficialPoolHook.NoListedToken.selector)));
        manager.initialize(k, SQRT_PRICE_1_1);
    }

    function test_aStaleListingCannotGetAPool() public {
        _list(address(lumen));
        vm.warp(block.timestamp + 31 * DAY);
        vm.expectRevert(
            _wrapped(IHooks.beforeInitialize.selector, abi.encodeWithSelector(OfficialPoolHook.NotTradable.selector, lumen))
        );
        manager.initialize(pool, SQRT_PRICE_1_1);
    }

    function test_aDelistedTokenCannotGetANewPool() public {
        _list(address(lumen));
        assertTrue(_order(address(lumen), OfficialRegistry.Kind.DELIST, 0, "TEST"));
        assertEq(hook.canCreate(address(lumen), address(base)), "delisted or stale");
        vm.expectRevert(
            _wrapped(IHooks.beforeInitialize.selector, abi.encodeWithSelector(OfficialPoolHook.NotTradable.selector, lumen))
        );
        manager.initialize(pool, SQRT_PRICE_1_1);
    }

    function test_nativeEthPairsWithAListedToken() public {
        _list(address(lumen));
        PoolKey memory k = _key(address(0), address(lumen));
        manager.initialize(k, SQRT_PRICE_1_1);
        modifyLiquidityRouter.modifyLiquidity{value: 1 ether}(k, LIQUIDITY_PARAMS, ZERO_BYTES);
    }

    // --- hook: trading -------------------------------------------------------------------------------------------

    function test_aListedTokenTradesBothWays() public {
        _open();
        bool buy = _buysLumen();
        swap(pool, buy, -1e15, ZERO_BYTES);
        swap(pool, !buy, -1e15, ZERO_BYTES);
    }

    function test_afterADelistBuyingStopsButSellingAndLeavingStayOpen() public {
        _open();
        assertTrue(_order(address(lumen), OfficialRegistry.Kind.DELIST, 0, "TEST"));
        bool buy = _buysLumen();
        vm.expectRevert(
            _wrapped(IHooks.beforeSwap.selector, abi.encodeWithSelector(OfficialPoolHook.BuyClosed.selector, lumen))
        );
        swap(pool, buy, -1e15, ZERO_BYTES);
        swap(pool, !buy, -1e15, ZERO_BYTES); // selling LUMEN still works
        vm.expectRevert(
            _wrapped(IHooks.beforeAddLiquidity.selector, abi.encodeWithSelector(OfficialPoolHook.NotTradable.selector, lumen))
        );
        modifyLiquidityRouter.modifyLiquidity(pool, LIQUIDITY_PARAMS, ZERO_BYTES);
        modifyLiquidityRouter.modifyLiquidity(pool, REMOVE_LIQUIDITY_PARAMS, ZERO_BYTES); // leaving still works
    }

    function test_aStaleListingStopsBuyingUntilRefreshed() public {
        _open();
        bool buy = _buysLumen();
        vm.warp(block.timestamp + 31 * DAY);
        vm.expectRevert(
            _wrapped(IHooks.beforeSwap.selector, abi.encodeWithSelector(OfficialPoolHook.BuyClosed.selector, lumen))
        );
        swap(pool, buy, -1e15, ZERO_BYTES);
        swap(pool, !buy, -1e15, ZERO_BYTES);
        assertTrue(_order(address(lumen), OfficialRegistry.Kind.REFRESH, uint64(block.timestamp + 30 * DAY), "TEST"));
        swap(pool, buy, -1e15, ZERO_BYTES);
    }

    function test_onlyThePoolManagerCallsTheHook() public {
        vm.expectRevert(OfficialPoolHook.NotPoolManager.selector);
        hook.beforeInitialize(address(this), pool, SQRT_PRICE_1_1);
    }

    function test_demoTokenHasItsSymbol() public {
        DemoToken t = new DemoToken("Lumen", "LUMEN", 1e24);
        assertEq(t.symbol(), "LUMEN");
        assertEq(t.balanceOf(address(this)), 1e24);
    }
}
