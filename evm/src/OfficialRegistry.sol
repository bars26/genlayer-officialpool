// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

interface ISymbol {
    function symbol() external view returns (string memory);
}

/// @title OfficialRegistry
/// @notice Base's copy of PoolGate's orders. PoolGate is a GenLayer Intelligent Contract: its validators decide that a
/// project's own website presents a token's address as that token (on Base), and record LIST, REFRESH and DELIST
/// orders, numbered 0, 1, 2, ..., each with the sha256 of its canonical text. Contracts on Base (OfficialPoolHook) ask
/// this registry whether a token is tradable.
///
/// Base cannot read GenLayer, so no single key is trusted to say what an order was:
/// - Attestors. An order is accepted only with signatures from `threshold` distinct attestors (2 of 3 here) over the
///   sha256 of its canonical text. Each attestor reads the order from PoolGate on GenLayer and recomputes that hash
///   before signing (scripts/attest.mjs). Anyone may submit a signed order and pay the gas.
/// - The safe direction is immediate: a DELIST applies as soon as it is accepted.
/// - The risky direction waits: a LIST or REFRESH (which make or keep a token tradable) is queued for `delay` seconds,
///   and settles only with one more signature, the confirmation of an attestor that did not sign it into the queue and
///   has read PoolGate too. Nothing becomes tradable because somebody was silent: without a confirmation the order stays
///   queued. Any single attestor can veto it until it is settled (scripts/watch.mjs); a vetoed number can be queued
///   again with the order PoolGate recorded. After the delay anyone settles the order by sending its fields again with
///   the confirmation; they must hash to the queued hash.
/// - Per token, orders take effect in PoolGate's order: an older order settled after a newer one for the same token is
///   refused. An order that does not fit (no contract, on-chain symbol differs, not listed, ...) is recorded as refused.
///
/// What is left to trust: that `threshold` + 1 attestors (all three here) do not sign the same forged LIST. The price is
/// liveness: an attestor can hold a listing back, by a veto or by silence, never create one; and `threshold` attestors
/// can stop trading with a forged DELIST, never start it. The demo's three attestor keys are held by one person; the
/// contract enforces the numbers whoever holds them.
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

    enum State {
        None,
        Queued,
        Applied,
        Refused,
        Vetoed
    }

    struct Listing {
        Status status;
        uint64 expires; // trading needs a confirmation newer than this minus PoolGate's 30 days
        uint64 seq; // the last order applied to this token
        string site;
        string symbol;
    }

    uint256 private constant HALF_N = 0x7fffffffffffffffffffffffffffffff5d576e7357a4501ddfe92f46681b20a0;

    uint8 public immutable threshold;
    uint64 public immutable delay;
    address public immutable deployer;
    address[] private _attestors;
    mapping(address => uint8) public attestorIndex; // 1-based; 0: not an attestor

    /// @notice PoolGate's address on GenLayer Studio, for anyone comparing the two chains.
    string public gate;
    /// @notice The next new order number this registry accepts.
    uint64 public nextSeq;

    mapping(address => Listing) internal listings;
    mapping(address => uint64) public lastSeqOf; // token -> 1 + the last order applied to it (0: none)
    mapping(uint64 => bytes32) public orderHash;
    mapping(uint64 => State) public state;
    mapping(uint64 => uint64) public readyAt;
    mapping(uint64 => uint256) public queuedBy; // bit i: the attestor with attestorIndex i signed it into the queue
    mapping(uint64 => string) public refused; // why an order was not applied
    mapping(uint64 => string) public vetoReason;

    event Queued(uint64 indexed seq, address indexed token, Kind kind, bytes32 hash, uint64 readyAt, uint256 signers);
    event Confirmed(uint64 indexed seq, address indexed by, bytes32 hash);
    event Vetoed(uint64 indexed seq, address indexed by, bytes32 hash, string reason);
    event Applied(
        uint64 indexed seq, address indexed token, Kind kind, uint64 expires, string site, string symbol, bytes32 hash
    );
    event Refused(uint64 indexed seq, address indexed token, Kind kind, string why, bytes32 hash);

    error BadConfig();
    error NotDeployer();
    error GateAlreadySet();
    error NotAttestor();
    error OutOfOrder(uint64 expected);
    error BadSignature();
    error UnknownSigner(address signer);
    error DuplicateSigner(address signer);
    error NotEnoughSignatures(uint256 have, uint256 need);
    error NotQueued();
    error TooEarly(uint64 readyAt);
    error ConfirmerSignedTheQueue(address signer);
    error NotTheQueuedOrder();

    constructor(address[] memory attestors_, uint8 threshold_, uint64 delay_, string memory gate_) {
        uint256 n = attestors_.length;
        // At least one attestor must be left over to confirm what the others queued.
        if (n > 16 || threshold_ < 2 || threshold_ >= n || 2 * uint256(threshold_) <= n) revert BadConfig();
        for (uint256 i = 0; i < n; i++) {
            address a = attestors_[i];
            if (a == address(0) || attestorIndex[a] != 0) revert BadConfig();
            attestorIndex[a] = uint8(i + 1);
            _attestors.push(a);
        }
        threshold = threshold_;
        delay = delay_;
        deployer = msg.sender;
        gate = gate_;
    }

    function attestors() external view returns (address[] memory) {
        return _attestors;
    }

    /// @notice Names PoolGate once, when the registry was deployed before it (each needs the other's address).
    function setGate(string calldata gate_) external {
        if (msg.sender != deployer) revert NotDeployer();
        if (bytes(gate).length != 0) revert GateAlreadySet();
        gate = gate_;
    }

    /// @notice What an attestor signs for an order hash (EIP-191 personal_sign of this 32-byte value).
    function attestation(bytes32 hash) public view returns (bytes32) {
        return keccak256(abi.encode("OfficialPool order", block.chainid, address(this), hash));
    }

    /// @notice What another attestor signs to let a queued order settle. Not the same value as `attestation`, so a
    /// signature that queues an order can never be passed off as its confirmation.
    function confirmation(bytes32 hash) public view returns (bytes32) {
        return keccak256(abi.encode("OfficialPool confirmation", block.chainid, address(this), hash));
    }

    /// @notice Accepts PoolGate's order `seq` with `threshold` attestor signatures over its hash: a DELIST applies now,
    /// a LIST or REFRESH is queued for `delay` seconds. `seq` is the next number, or a vetoed one again. Anyone may call.
    function submit(
        uint64 seq,
        address token,
        Kind kind,
        uint64 expires,
        string calldata site,
        string calldata symbol,
        bytes[] calldata signatures
    ) external returns (bytes32 h) {
        if (seq == nextSeq) nextSeq = seq + 1;
        else if (seq > nextSeq || state[seq] != State.Vetoed) revert OutOfOrder(nextSeq);
        h = sha256(bytes(canonical(seq, token, kind, expires, site, symbol)));
        uint256 signers = _verify(h, signatures);
        orderHash[seq] = h;
        if (kind == Kind.DELIST) {
            emit Queued(seq, token, kind, h, uint64(block.timestamp), signers);
            _apply(seq, token, kind, expires, site, symbol, h);
            return h;
        }
        uint64 at = uint64(block.timestamp) + delay;
        state[seq] = State.Queued;
        readyAt[seq] = at;
        queuedBy[seq] = signers;
        emit Queued(seq, token, kind, h, at, signers);
    }

    /// @notice Any one attestor stops a queued LIST or REFRESH, at any time before it is settled (say why).
    function veto(uint64 seq, string calldata reason) external {
        if (attestorIndex[msg.sender] == 0) revert NotAttestor();
        if (state[seq] != State.Queued) revert NotQueued();
        state[seq] = State.Vetoed;
        vetoReason[seq] = reason;
        emit Vetoed(seq, msg.sender, orderHash[seq], reason);
    }

    /// @notice After the delay, anyone settles a queued order by sending its fields again with the confirmation of an
    /// attestor that did not queue it.
    function settle(
        uint64 seq,
        address token,
        Kind kind,
        uint64 expires,
        string calldata site,
        string calldata symbol,
        bytes calldata confirmed
    ) external returns (bool applied) {
        if (state[seq] != State.Queued) revert NotQueued();
        if (block.timestamp < readyAt[seq]) revert TooEarly(readyAt[seq]);
        bytes32 h = sha256(bytes(canonical(seq, token, kind, expires, site, symbol)));
        if (h != orderHash[seq]) revert NotTheQueuedOrder();
        _checkConfirmation(seq, h, confirmed);
        return _apply(seq, token, kind, expires, site, symbol, h);
    }

    function _apply(
        uint64 seq,
        address token,
        Kind kind,
        uint64 expires,
        string calldata site,
        string calldata symbol,
        bytes32 h
    ) internal returns (bool) {
        string memory why = lastSeqOf[token] > seq
            ? "a later order for this token was applied first"
            : _check(token, kind, expires, symbol);
        if (bytes(why).length > 0) {
            state[seq] = State.Refused;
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
        lastSeqOf[token] = seq + 1;
        state[seq] = State.Applied;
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

    /// @dev The confirmation must come from an attestor whose signature did not queue the order.
    function _checkConfirmation(uint64 seq, bytes32 h, bytes calldata confirmed) internal {
        address confirmer = _recover(_digest(confirmation(h)), confirmed);
        uint8 idx = attestorIndex[confirmer];
        if (idx == 0) revert UnknownSigner(confirmer);
        if (queuedBy[seq] & (1 << idx) != 0) revert ConfirmerSignedTheQueue(confirmer);
        emit Confirmed(seq, confirmer, h);
    }

    function _verify(bytes32 h, bytes[] calldata signatures) internal view returns (uint256 seen) {
        bytes32 digest = _digest(attestation(h));
        uint256 count;
        for (uint256 i = 0; i < signatures.length; i++) {
            address signer = _recover(digest, signatures[i]);
            uint8 idx = attestorIndex[signer];
            if (idx == 0) revert UnknownSigner(signer);
            uint256 bit = 1 << idx;
            if (seen & bit != 0) revert DuplicateSigner(signer);
            seen |= bit;
            count++;
        }
        if (count < threshold) revert NotEnoughSignatures(count, threshold);
    }

    function _digest(bytes32 word) internal pure returns (bytes32) {
        return keccak256(abi.encodePacked("\x19Ethereum Signed Message:\n32", word));
    }

    function _recover(bytes32 digest, bytes calldata sig) internal pure returns (address signer) {
        if (sig.length != 65) revert BadSignature();
        bytes32 r = bytes32(sig[0:32]);
        bytes32 s = bytes32(sig[32:64]);
        uint8 v = uint8(sig[64]);
        if (v < 27) v += 27;
        if ((v != 27 && v != 28) || uint256(s) > HALF_N) revert BadSignature();
        signer = ecrecover(digest, v, r, s);
        if (signer == address(0)) revert BadSignature();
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
