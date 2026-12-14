// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {IHooks} from "v4-core/src/interfaces/IHooks.sol";
import {IPoolManager} from "v4-core/src/interfaces/IPoolManager.sol";
import {Hooks} from "v4-core/src/libraries/Hooks.sol";
import {PoolKey} from "v4-core/src/types/PoolKey.sol";
import {Currency} from "v4-core/src/types/Currency.sol";
import {BalanceDelta} from "v4-core/src/types/BalanceDelta.sol";
import {BeforeSwapDelta, BeforeSwapDeltaLibrary} from "v4-core/src/types/BeforeSwapDelta.sol";
import {OfficialRegistry} from "./OfficialRegistry.sol";

/// @title OfficialPoolHook
/// @notice A Uniswap v4 hook for pools of tokens whose own project website presents them as official, as decided by
/// GenLayer validators (PoolGate) and copied to Base by OfficialRegistry.
///
/// - A pool can be created only for a listed, tradable token, paired with native ETH, the base asset, or another
///   listed token. A token borrowing a project's name and symbol cannot get a pool here.
/// - When the project's site later warns about the token or lists it among others (a migration, a compromised
///   contract), PoolGate delists it: from then on nobody can buy it or add liquidity here, while selling it and removing
///   liquidity stay open, so holders can always leave.
/// - The same holds while a listing is stale: the site's claim must be confirmed within PoolGate's window.
///
/// The hook holds no funds and has no owner.
contract OfficialPoolHook is IHooks {
    IPoolManager public immutable manager;
    OfficialRegistry public immutable registry;
    /// @notice A token that is never checked (Base Sepolia USDC in the demo). Native ETH is always allowed.
    address public immutable baseAsset;

    error NotPoolManager();
    error HookNotImplemented();
    error NoListedToken();
    error NotListed(address token);
    error NotTradable(address token);
    error BuyClosed(address token);

    constructor(IPoolManager manager_, OfficialRegistry registry_, address baseAsset_) {
        manager = manager_;
        registry = registry_;
        baseAsset = baseAsset_;
        Hooks.validateHookPermissions(IHooks(address(this)), permissions());
    }

    function permissions() public pure returns (Hooks.Permissions memory p) {
        p.beforeInitialize = true;
        p.beforeAddLiquidity = true;
        p.beforeSwap = true;
    }

    modifier onlyManager() {
        if (msg.sender != address(manager)) revert NotPoolManager();
        _;
    }

    function _base(address t) internal view returns (bool) {
        return t == address(0) || t == baseAsset;
    }

    /// @notice A token PoolGate has listed at some point (listed now or delisted).
    function _known(address t) internal view returns (bool) {
        return registry.status(t) != OfficialRegistry.Status.NONE;
    }

    /// @notice Why a pool with these two currencies cannot be created now ("" when it can). For UIs.
    function canCreate(address a, address b) public view returns (string memory) {
        if (_base(a) && _base(b)) return "no listed token in the pair";
        address[2] memory pair = [a, b];
        for (uint256 i; i < 2; i++) {
            address t = pair[i];
            if (_base(t)) continue;
            if (!_known(t)) return "not listed by PoolGate";
            if (!registry.tradable(t)) return "delisted or stale";
        }
        return "";
    }

    function beforeInitialize(address, PoolKey calldata key, uint160) external view onlyManager returns (bytes4) {
        address a = Currency.unwrap(key.currency0);
        address b = Currency.unwrap(key.currency1);
        if (_base(a) && _base(b)) revert NoListedToken();
        address[2] memory pair = [a, b];
        for (uint256 i; i < 2; i++) {
            address t = pair[i];
            if (_base(t)) continue;
            if (!_known(t)) revert NotListed(t);
            if (!registry.tradable(t)) revert NotTradable(t);
        }
        return IHooks.beforeInitialize.selector;
    }

    function beforeAddLiquidity(address, PoolKey calldata key, IPoolManager.ModifyLiquidityParams calldata, bytes calldata)
        external
        view
        onlyManager
        returns (bytes4)
    {
        address[2] memory pair = [Currency.unwrap(key.currency0), Currency.unwrap(key.currency1)];
        for (uint256 i; i < 2; i++) {
            address t = pair[i];
            if (!_base(t) && !registry.tradable(t)) revert NotTradable(t);
        }
        return IHooks.beforeAddLiquidity.selector;
    }

    function beforeSwap(address, PoolKey calldata key, IPoolManager.SwapParams calldata params, bytes calldata)
        external
        view
        onlyManager
        returns (bytes4, BeforeSwapDelta, uint24)
    {
        // zeroForOne pays currency0 and receives currency1: the currency received is the one being bought.
        address bought = Currency.unwrap(params.zeroForOne ? key.currency1 : key.currency0);
        if (!_base(bought) && !registry.tradable(bought)) revert BuyClosed(bought);
        return (IHooks.beforeSwap.selector, BeforeSwapDeltaLibrary.ZERO_DELTA, 0);
    }

    // --- not used --------------------------------------------------------------------------------------------------

    function afterInitialize(address, PoolKey calldata, uint160, int24) external pure returns (bytes4) {
        revert HookNotImplemented();
    }

    function afterAddLiquidity(
        address,
        PoolKey calldata,
        IPoolManager.ModifyLiquidityParams calldata,
        BalanceDelta,
        BalanceDelta,
        bytes calldata
    ) external pure returns (bytes4, BalanceDelta) {
        revert HookNotImplemented();
    }

    function beforeRemoveLiquidity(address, PoolKey calldata, IPoolManager.ModifyLiquidityParams calldata, bytes calldata)
        external
        pure
        returns (bytes4)
    {
        revert HookNotImplemented();
    }

    function afterRemoveLiquidity(
        address,
        PoolKey calldata,
        IPoolManager.ModifyLiquidityParams calldata,
        BalanceDelta,
        BalanceDelta,
        bytes calldata
    ) external pure returns (bytes4, BalanceDelta) {
        revert HookNotImplemented();
    }

    function afterSwap(address, PoolKey calldata, IPoolManager.SwapParams calldata, BalanceDelta, bytes calldata)
        external
        pure
        returns (bytes4, int128)
    {
        revert HookNotImplemented();
    }

    function beforeDonate(address, PoolKey calldata, uint256, uint256, bytes calldata) external pure returns (bytes4) {
        revert HookNotImplemented();
    }

    function afterDonate(address, PoolKey calldata, uint256, uint256, bytes calldata) external pure returns (bytes4) {
        revert HookNotImplemented();
    }
}
