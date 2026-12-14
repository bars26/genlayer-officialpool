// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

interface ISymbol {
    function symbol() external view returns (string memory);
}

/// @title OfficialRegistry
/// @notice Base's copy of PoolGate's orders. PoolGate is a GenLayer Intelligent Contract: its validators decide that a
/// project's own website presents a token's address as that token (on Base), and record LIST, REFRESH and DELIST
/// orders, numbered 0, 1, 2, ... This registry applies those orders, in that order and each once, so that contracts on
/// Base (OfficialPoolHook) can ask whether a token is tradable.
///
/// - Orders arrive in sequence: order n is applied only after order n - 1, never twice, never skipped.
/// - An order that does not fit is recorded as refused and the sequence moves on, so nothing can get stuck. A LIST is
///   refused when the token has no code or its on-chain symbol() is not the symbol GenLayer's validators read.
/// - Every applied order stores sha256 of the same text PoolGate hashes (`canonical`), so anyone can compare the two
///   chains order by order (the OfficialPool site does).
///
/// Trust: the relayer is a watcher (Internet Court connector pattern B). It cannot list a token that PoolGate did not
/// list without that showing as a mismatch of the two chains, and it cannot reorder, repeat or skip orders.
contract OfficialRegistry {
    enum Kind {
        NONE,
        LIST,
        REFRESH,
        DELIST
    }

    enum Status {
        NONE,
        LISTED,
        DELISTED
    }

    struct Listing {
        Status status;
        uint64 expires; // trading needs a confirmation newer than this minus PoolGate's 30 days
        uint64 seq; // the last order applied to this token
        string site;
        string symbol;
    }

    address public immutable relayer;
    /// @notice PoolGate's address on GenLayer Studio, for anyone comparing the two chains.
    string public gate;
    uint64 public nextSeq;

    mapping(address => Listing) internal listings;
    mapping(uint64 => bytes32) public orderHash;
    mapping(uint64 => string) public refused; // order -> why it was refused ("" when applied)

    event Applied(
        uint64 indexed seq, address indexed token, Kind kind, uint64 expires, string site, string symbol, bytes32 hash
    );
    event Refused(uint64 indexed seq, address indexed token, Kind kind, string why, bytes32 hash);

    error NotRelayer();
    error OutOfOrder(uint64 expected);
    error GateAlreadySet();

    constructor(address relayer_, string memory gate_) {
        relayer = relayer_;
        gate = gate_;
    }

    /// @notice Names PoolGate once, when the registry was deployed before it (each needs the other's address).
    function setGate(string calldata gate_) external {
        if (msg.sender != relayer) revert NotRelayer();
        if (bytes(gate).length != 0) revert GateAlreadySet();
        gate = gate_;
    }

    /// @notice Applies PoolGate's order `seq`. Only the relayer; only the next order.
    function applyOrder(uint64 seq, address token, Kind kind, uint64 expires, string calldata site, string calldata symbol)
        external
        returns (bool applied)
    {
        if (msg.sender != relayer) revert NotRelayer();
        if (seq != nextSeq) revert OutOfOrder(nextSeq);
        nextSeq = seq + 1;
        bytes32 h = sha256(bytes(canonical(seq, token, kind, expires, site, symbol)));
        orderHash[seq] = h;
        string memory why = _check(token, kind, expires, symbol);
        if (bytes(why).length > 0) {
            refused[seq] = why;
            emit Refused(seq, token, kind, why, h);
            return false;
        }
        Listing storage l = listings[token];
        if (kind == Kind.LIST) {
            l.site = site;
            l.symbol = symbol;
            l.status = Status.LISTED;
        } else if (kind == Kind.DELIST) {
            l.status = Status.DELISTED;
        }
        l.expires = expires;
        l.seq = seq;
        emit Applied(seq, token, kind, expires, site, symbol, h);
        return true;
    }

    function _check(address token, Kind kind, uint64 expires, string calldata symbol)
        internal
        view
        returns (string memory)
    {
        Listing storage l = listings[token];
        if (kind == Kind.LIST) {
            if (l.status == Status.LISTED) return "already listed";
            if (token.code.length == 0) return "no contract at this address";
            try ISymbol(token).symbol() returns (string memory s) {
                if (keccak256(bytes(s)) != keccak256(bytes(symbol))) return "on-chain symbol differs";
            } catch {
                return "symbol() failed";
            }
            return "";
        }
        if (kind == Kind.REFRESH) {
            if (l.status != Status.LISTED) return "not listed";
            if (expires <= l.expires) return "not newer";
            return "";
        }
        if (kind == Kind.DELIST) return l.status == Status.LISTED ? "" : "not listed";
        return "unknown kind";
    }

    // --- views ---------------------------------------------------------------------------------------------------

    function status(address token) external view returns (Status) {
        return listings[token].status;
    }

    /// @notice Listed, and confirmed recently enough (`expires` not reached).
    function tradable(address token) public view returns (bool) {
        Listing storage l = listings[token];
        return l.status == Status.LISTED && block.timestamp < l.expires;
    }

    function listing(address token) external view returns (Listing memory) {
        return listings[token];
    }

    /// @notice The text both chains hash for an order: "seq|token|KIND|expires|site|symbol", the token in lower case.
    function canonical(uint64 seq, address token, Kind kind, uint64 expires, string memory site, string memory symbol)
        public
        pure
        returns (string memory)
    {
        return string.concat(
            _dec(seq), "|", _hex(token), "|", _kind(kind), "|", _dec(expires), "|", site, "|", symbol
        );
    }

    function _kind(Kind k) internal pure returns (string memory) {
        if (k == Kind.LIST) return "LIST";
        if (k == Kind.REFRESH) return "REFRESH";
        if (k == Kind.DELIST) return "DELIST";
        return "NONE";
    }

    function _dec(uint256 v) internal pure returns (string memory) {
        if (v == 0) return "0";
        uint256 n;
        for (uint256 t = v; t != 0; t /= 10) n++;
        bytes memory b = new bytes(n);
        for (; v != 0; v /= 10) b[--n] = bytes1(uint8(48 + v % 10));
        return string(b);
    }

    function _hex(address a) internal pure returns (string memory) {
        bytes memory b = new bytes(42);
        b[0] = "0";
        b[1] = "x";
        bytes memory digits = "0123456789abcdef";
        uint160 v = uint160(a);
        for (uint256 i = 41; i > 1; i--) {
            b[i] = digits[v & 15];
            v >>= 4;
        }
        return string(b);
    }
}
