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
    uint256[3] pk = [uint256(0xA11CE), uint256(0xB0B), uint256(0xCA401)];
    address[3] att;
    uint64 constant DELAY = 1800;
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
        address[] memory a = new address[](3);
        for (uint256 i = 0; i < 3; i++) {
            att[i] = vm.addr(pk[i]);
            a[i] = att[i];
        }
        registry = new OfficialRegistry(a, 2, DELAY, "0xPoolGateOnStudio");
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

    function _hash(uint64 n, address token, OfficialRegistry.Kind kind, uint64 expires, string memory symbol)
        internal
        view
        returns (bytes32)
    {
        return sha256(bytes(registry.canonical(n, token, kind, expires, "lumen.example.org", symbol)));
    }

    function _sig(uint256 key, bytes32 h) internal view returns (bytes memory) {
        bytes32 d = keccak256(abi.encodePacked("\x19Ethereum Signed Message:\n32", registry.attestation(h)));
        (uint8 v, bytes32 r, bytes32 s_) = vm.sign(key, d);
        return abi.encodePacked(r, s_, v);
    }

    function _confirm(uint256 key, bytes32 h) internal view returns (bytes memory) {
        bytes32 d = keccak256(abi.encodePacked("\x19Ethereum Signed Message:\n32", registry.confirmation(h)));
        (uint8 v, bytes32 r, bytes32 s_) = vm.sign(key, d);
        return abi.encodePacked(r, s_, v);
    }

    function _sigs(uint256 k1, uint256 k2, bytes32 h) internal view returns (bytes[] memory s_) {
        s_ = new bytes[](2);
        s_[0] = _sig(k1, h);
        s_[1] = _sig(k2, h);
    }

    /// PoolGate's next order, signed by attestors 1 and 2: a DELIST applies at once, the rest after the delay.
    function _order(address token, OfficialRegistry.Kind kind, uint64 expires, string memory symbol)
        internal
        returns (bool)
    {
        uint64 n = seq++;
        bytes[] memory sigs = _sigs(pk[0], pk[1], _hash(n, token, kind, expires, symbol));
        registry.submit(n, token, kind, expires, "lumen.example.org", symbol, sigs);
        if (kind != OfficialRegistry.Kind.DELIST) {
            vm.warp(block.timestamp + DELAY);
            bytes memory c = _confirm(pk[2], _hash(n, token, kind, expires, symbol));
            registry.settle(n, token, kind, expires, "lumen.example.org", symbol, c);
        }
        return registry.state(n) == OfficialRegistry.State.Applied;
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

    function test_ordersArriveInSequence() public {
        bytes[] memory s1 = _sigs(pk[0], pk[1], _hash(1, address(lumen), OfficialRegistry.Kind.LIST, 1, "TEST"));
        vm.expectRevert(abi.encodeWithSelector(OfficialRegistry.OutOfOrder.selector, 0));
        registry.submit(1, address(lumen), OfficialRegistry.Kind.LIST, 1, "lumen.example.org", "TEST", s1);
        _list(address(lumen));
        bytes[] memory s0 = _sigs(pk[1], pk[2], _hash(0, address(lumen), OfficialRegistry.Kind.DELIST, 0, "TEST"));
        vm.expectRevert(abi.encodeWithSelector(OfficialRegistry.OutOfOrder.selector, 1));
        registry.submit(0, address(lumen), OfficialRegistry.Kind.DELIST, 0, "lumen.example.org", "TEST", s0);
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

    function test_theGateIsNamedOnceByTheDeployer() public {
        address[] memory a = new address[](3);
        for (uint256 i = 0; i < 3; i++) a[i] = att[i];
        OfficialRegistry r = new OfficialRegistry(a, 2, DELAY, "");
        vm.prank(att[0]);
        vm.expectRevert(OfficialRegistry.NotDeployer.selector);
        r.setGate("0xabc");
        r.setGate("0xabc");
        assertEq(r.gate(), "0xabc");
        vm.expectRevert(OfficialRegistry.GateAlreadySet.selector);
        r.setGate("0xdef");
    }

    function test_badConfigsAreRefused() public {
        address[] memory a = new address[](3);
        for (uint256 i = 0; i < 3; i++) a[i] = att[i];
        vm.expectRevert(OfficialRegistry.BadConfig.selector);
        new OfficialRegistry(a, 1, DELAY, ""); // one key alone
        vm.expectRevert(OfficialRegistry.BadConfig.selector);
        new OfficialRegistry(a, 3, DELAY, ""); // nobody left to confirm
        a[2] = a[1];
        vm.expectRevert(OfficialRegistry.BadConfig.selector);
        new OfficialRegistry(a, 2, DELAY, ""); // the same key twice
    }

    // --- the v1 review's case: a LIST PoolGate never issued ---------------------------------------------------------

    function _forged() internal view returns (bytes32) {
        // An unlisted contract, its matching symbol, a future expiry.
        return _hash(0, address(fake), OfficialRegistry.Kind.LIST, uint64(block.timestamp + 30 * DAY), "TEST");
    }

    function test_oneKeyCannotListAToken() public {
        bytes[] memory one = new bytes[](1);
        one[0] = _sig(pk[0], _forged());
        uint64 exp = uint64(block.timestamp + 30 * DAY);
        vm.expectRevert(abi.encodeWithSelector(OfficialRegistry.NotEnoughSignatures.selector, 1, 2));
        registry.submit(0, address(fake), OfficialRegistry.Kind.LIST, exp, "lumen.example.org", "TEST", one);
        assertFalse(registry.tradable(address(fake)));
    }

    function test_theSameKeyTwiceOrAStrangerDoesNotCount() public {
        uint64 exp = uint64(block.timestamp + 30 * DAY);
        bytes[] memory twice = _sigs(pk[0], pk[0], _forged());
        vm.expectRevert(abi.encodeWithSelector(OfficialRegistry.DuplicateSigner.selector, att[0]));
        registry.submit(0, address(fake), OfficialRegistry.Kind.LIST, exp, "lumen.example.org", "TEST", twice);
        bytes[] memory stranger = _sigs(pk[0], 0xBAD, _forged());
        vm.expectRevert(abi.encodeWithSelector(OfficialRegistry.UnknownSigner.selector, vm.addr(0xBAD)));
        registry.submit(0, address(fake), OfficialRegistry.Kind.LIST, exp, "lumen.example.org", "TEST", stranger);
    }

    function test_aQueuedListIsNotTradableDuringTheDelay() public {
        uint64 exp = uint64(block.timestamp + 30 * DAY);
        bytes[] memory sigs = _sigs(pk[0], pk[1], _forged());
        registry.submit(0, address(fake), OfficialRegistry.Kind.LIST, exp, "lumen.example.org", "TEST", sigs);
        assertEq(uint8(registry.state(0)), uint8(OfficialRegistry.State.Queued));
        assertFalse(registry.tradable(address(fake)));
        assertEq(hook.canCreate(address(base), address(fake)), "not listed by PoolGate");
        bytes memory c = _confirm(pk[2], _forged());
        vm.expectRevert(abi.encodeWithSelector(OfficialRegistry.TooEarly.selector, uint64(block.timestamp + DELAY)));
        registry.settle(0, address(fake), OfficialRegistry.Kind.LIST, exp, "lumen.example.org", "TEST", c);
    }

    function test_aForgedListByTwoKeysIsVetoedByTheThird() public {
        uint64 exp = uint64(block.timestamp + 30 * DAY);
        bytes[] memory sigs = _sigs(pk[0], pk[1], _forged());
        registry.submit(0, address(fake), OfficialRegistry.Kind.LIST, exp, "lumen.example.org", "TEST", sigs);
        vm.prank(att[2]); // the watcher: PoolGate has no such order
        registry.veto(0, "PoolGate has no order 0");
        bytes memory c = _confirm(pk[2], _forged());
        vm.warp(block.timestamp + DELAY);
        vm.expectRevert(OfficialRegistry.NotQueued.selector);
        registry.settle(0, address(fake), OfficialRegistry.Kind.LIST, exp, "lumen.example.org", "TEST", c);
        assertFalse(registry.tradable(address(fake)));
        PoolKey memory k = _key(address(base), address(fake));
        vm.expectRevert(
            _wrapped(IHooks.beforeInitialize.selector, abi.encodeWithSelector(OfficialPoolHook.NotListed.selector, fake))
        );
        manager.initialize(k, SQRT_PRICE_1_1);
        // The number is used again for the order PoolGate did record (here: a LIST of lumen).
        uint64 exp2 = uint64(block.timestamp + 30 * DAY);
        bytes[] memory real = _sigs(pk[1], pk[2], _hash(0, address(lumen), OfficialRegistry.Kind.LIST, exp2, "TEST"));
        registry.submit(0, address(lumen), OfficialRegistry.Kind.LIST, exp2, "lumen.example.org", "TEST", real);
        vm.warp(block.timestamp + DELAY);
        // Attestor 3 helped queue it this time, so attestor 1 confirms.
        c = _confirm(pk[0], _hash(0, address(lumen), OfficialRegistry.Kind.LIST, exp2, "TEST"));
        assertTrue(registry.settle(0, address(lumen), OfficialRegistry.Kind.LIST, exp2, "lumen.example.org", "TEST", c));
        assertTrue(registry.tradable(address(lumen)));
    }

    /// Two compromised attestors queue a LIST and the third stays silent: it never becomes tradable.
    function test_aForgedListCannotSettleWhileTheThirdIsSilent() public {
        uint64 exp = uint64(block.timestamp + 30 * DAY);
        bytes32 h = _forged();
        registry.submit(0, address(fake), OfficialRegistry.Kind.LIST, exp, "lumen.example.org", "TEST", _sigs(pk[0], pk[1], h));
        vm.warp(block.timestamp + 20 * DAY);
        bytes memory own = _confirm(pk[1], h);
        vm.expectRevert(abi.encodeWithSelector(OfficialRegistry.ConfirmerSignedTheQueue.selector, att[1]));
        registry.settle(0, address(fake), OfficialRegistry.Kind.LIST, exp, "lumen.example.org", "TEST", own);
        bytes memory stranger = _confirm(0xBAD, h);
        vm.expectRevert(abi.encodeWithSelector(OfficialRegistry.UnknownSigner.selector, vm.addr(0xBAD)));
        registry.settle(0, address(fake), OfficialRegistry.Kind.LIST, exp, "lumen.example.org", "TEST", stranger);
        bytes memory queueSig = _sig(pk[2], h); // signs `attestation`, not `confirmation`
        vm.expectPartialRevert(OfficialRegistry.UnknownSigner.selector);
        registry.settle(0, address(fake), OfficialRegistry.Kind.LIST, exp, "lumen.example.org", "TEST", queueSig);
        vm.expectRevert(OfficialRegistry.BadSignature.selector);
        registry.settle(0, address(fake), OfficialRegistry.Kind.LIST, exp, "lumen.example.org", "TEST", "");
        assertFalse(registry.tradable(address(fake)));
        assertEq(hook.canCreate(address(base), address(fake)), "not listed by PoolGate");
        vm.prank(att[2]); // however late, the veto still works and frees the number
        registry.veto(0, "PoolGate has no order 0");
        _list(address(lumen));
        assertTrue(registry.tradable(address(lumen)));
    }

    function test_vetoOnlyByAnAttestorUntilSettledAndNeverForADelist() public {
        registry.submit(
            0, address(lumen), OfficialRegistry.Kind.LIST, uint64(block.timestamp + 30 * DAY), "lumen.example.org", "TEST",
            _sigs(pk[0], pk[1], _hash(0, address(lumen), OfficialRegistry.Kind.LIST, uint64(block.timestamp + 30 * DAY), "TEST"))
        );
        vm.expectRevert(OfficialRegistry.NotAttestor.selector);
        registry.veto(0, "no");
        vm.prank(att[2]);
        registry.veto(0, "for the test");
        _list(address(lumen));
        vm.prank(att[2]);
        vm.expectRevert(OfficialRegistry.NotQueued.selector);
        registry.veto(0, "settled already");
        assertTrue(_order(address(lumen), OfficialRegistry.Kind.DELIST, 0, "TEST")); // applies at once
        vm.prank(att[2]);
        vm.expectRevert(OfficialRegistry.NotQueued.selector);
        registry.veto(1, "nothing to veto");
    }

    function test_settleNeedsTheQueuedFields() public {
        uint64 exp = uint64(block.timestamp + 30 * DAY);
        bytes[] memory sigs = _sigs(pk[0], pk[1], _hash(0, address(lumen), OfficialRegistry.Kind.LIST, exp, "TEST"));
        registry.submit(0, address(lumen), OfficialRegistry.Kind.LIST, exp, "lumen.example.org", "TEST", sigs);
        vm.warp(block.timestamp + DELAY);
        bytes memory c = _confirm(pk[2], _hash(0, address(lumen), OfficialRegistry.Kind.LIST, exp, "TEST"));
        vm.expectRevert(OfficialRegistry.NotTheQueuedOrder.selector);
        registry.settle(0, address(fake), OfficialRegistry.Kind.LIST, exp, "lumen.example.org", "TEST", c);
        assertTrue(registry.settle(0, address(lumen), OfficialRegistry.Kind.LIST, exp, "lumen.example.org", "TEST", c));
    }

    function test_aListSettledAfterALaterDelistIsRefused() public {
        _list(address(lumen)); // order 0
        uint64 exp = uint64(block.timestamp + 40 * DAY);
        bytes[] memory r = _sigs(pk[0], pk[1], _hash(1, address(lumen), OfficialRegistry.Kind.REFRESH, exp, "TEST"));
        registry.submit(1, address(lumen), OfficialRegistry.Kind.REFRESH, exp, "lumen.example.org", "TEST", r);
        bytes[] memory d = _sigs(pk[0], pk[1], _hash(2, address(lumen), OfficialRegistry.Kind.DELIST, 0, "TEST"));
        registry.submit(2, address(lumen), OfficialRegistry.Kind.DELIST, 0, "lumen.example.org", "TEST", d);
        vm.warp(block.timestamp + DELAY);
        bytes memory c = _confirm(pk[2], _hash(1, address(lumen), OfficialRegistry.Kind.REFRESH, exp, "TEST"));
        assertFalse(registry.settle(1, address(lumen), OfficialRegistry.Kind.REFRESH, exp, "lumen.example.org", "TEST", c));
        assertEq(registry.refused(1), "a later order for this token was applied first");
        assertFalse(registry.tradable(address(lumen)));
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
        uint64 exp = uint64(block.timestamp + 30 * DAY);
        _list(address(lumen));
        string memory text = registry.canonical(0, address(lumen), OfficialRegistry.Kind.LIST, exp, "lumen.example.org", "TEST");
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
