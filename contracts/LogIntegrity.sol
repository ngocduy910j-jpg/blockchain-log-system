// SPDX-License-Identifier: MIT
pragma solidity ^0.8.19;

/**
 * @title LogIntegrity
 * @dev Smart Contract bảo vệ tính toàn vẹn của log an ninh mạng
 * Lưu trữ hash SHA-256 của log lên Blockchain để đảm bảo tính bất biến
 */
contract LogIntegrity {
    
    // ==================== STRUCTS ====================
    struct LogRecord {
        string logId;           // ID của log
        bytes32 hashValue;      // SHA-256 hash của nội dung log
        uint256 timestamp;      // Thời gian ghi lên blockchain
        address recorder;       // Địa chỉ ghi log
        bool exists;            // Log có tồn tại không
    }
    
    // ==================== STATE VARIABLES ====================
    address public owner;
    uint256 public totalLogs;
    
    // mapping từ logId (string) => LogRecord
    mapping(string => LogRecord) private logRecords;
    
    // Danh sách tất cả logId đã được ghi
    string[] private logIds;
    
    // ==================== EVENTS ====================
    event LogHashStored(
        string indexed logId,
        bytes32 hashValue,
        uint256 timestamp,
        address indexed recorder
    );
    
    event LogVerified(
        string indexed logId,
        bool isIntact,
        uint256 timestamp
    );
    
    // ==================== MODIFIERS ====================
    modifier onlyOwner() {
        require(msg.sender == owner, "Chi owner moi co quyen thuc hien");
        _;
    }
    
    modifier logExists(string memory logId) {
        require(logRecords[logId].exists, "Log ID khong ton tai tren Blockchain");
        _;
    }
    
    // ==================== CONSTRUCTOR ====================
    constructor() {
        owner = msg.sender;
        totalLogs = 0;
    }
    
    // ==================== MAIN FUNCTIONS ====================
    
    /**
     * @dev Lưu hash của log lên blockchain
     * @param logId ID định danh của log
     * @param hashHex Hash SHA-256 dạng hex string (bytes32)
     */
    function storeLogHash(string memory logId, bytes32 hashHex) public {
        require(bytes(logId).length > 0, "Log ID khong duoc de trong");
        require(!logRecords[logId].exists, "Log ID nay da ton tai tren Blockchain");
        
        logRecords[logId] = LogRecord({
            logId: logId,
            hashValue: hashHex,
            timestamp: block.timestamp,
            recorder: msg.sender,
            exists: true
        });
        
        logIds.push(logId);
        totalLogs++;
        
        emit LogHashStored(logId, hashHex, block.timestamp, msg.sender);
    }
    
    /**
     * @dev Lấy hash đã lưu trên blockchain của một log
     * @param logId ID của log cần truy vấn
     * @return hashValue Hash SHA-256 đã lưu
     * @return timestamp Thời gian ghi
     * @return recorder Địa chỉ đã ghi
     */
    function getLogHash(string memory logId) 
        public 
        view 
        logExists(logId) 
        returns (
            bytes32 hashValue,
            uint256 timestamp,
            address recorder
        ) 
    {
        LogRecord memory record = logRecords[logId];
        return (record.hashValue, record.timestamp, record.recorder);
    }
    
    /**
     * @dev Verify tính toàn vẹn của log bằng cách so sánh hash
     * @param logId ID của log
     * @param currentHash Hash hiện tại của log (tính từ nội dung log trong DB)
     * @return isIntact true nếu log còn nguyên vẹn, false nếu bị sửa đổi
     */
    function verifyLogIntegrity(string memory logId, bytes32 currentHash) 
        public 
        logExists(logId) 
        returns (bool isIntact) 
    {
        bytes32 storedHash = logRecords[logId].hashValue;
        isIntact = (storedHash == currentHash);
        
        emit LogVerified(logId, isIntact, block.timestamp);
        return isIntact;
    }
    
    /**
     * @dev Kiểm tra xem log đã được ghi lên blockchain chưa
     * @param logId ID của log
     * @return bool true nếu đã tồn tại
     */
    function isLogRecorded(string memory logId) public view returns (bool) {
        return logRecords[logId].exists;
    }
    
    /**
     * @dev Lấy toàn bộ danh sách logId đã ghi trên blockchain
     * @return string[] Mảng tất cả logId
     */
    function getAllLogIds() public view returns (string[] memory) {
        return logIds;
    }
    
    /**
     * @dev Lấy thông tin đầy đủ của một log record
     */
    function getLogRecord(string memory logId) 
        public 
        view 
        logExists(logId)
        returns (
            string memory id,
            bytes32 hashValue,
            uint256 timestamp,
            address recorder,
            bool exists
        ) 
    {
        LogRecord memory r = logRecords[logId];
        return (r.logId, r.hashValue, r.timestamp, r.recorder, r.exists);
    }
    
    /**
     * @dev Lấy tổng số log đã ghi
     */
    function getTotalLogs() public view returns (uint256) {
        return totalLogs;
    }
}
