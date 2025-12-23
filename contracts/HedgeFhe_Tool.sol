pragma solidity ^0.8.24;

import { FHE, euint32, externalEuint32 } from "@fhevm/solidity/lib/FHE.sol";
import { ZamaEthereumConfig } from "@fhevm/solidity/config/ZamaConfig.sol";

contract HedgeFhe_Tool is ZamaEthereumConfig {
    
    struct HedgeData {
        string hedgeId;                    
        euint32 encryptedPosition;        
        uint256 publicLeverage;          
        uint256 publicCollateral;          
        string hedgeStrategy;            
        address creator;               
        uint256 timestamp;             
        uint32 decryptedPosition; 
        bool isVerified; 
    }
    

    mapping(string => HedgeData) public hedgeData;
    
    string[] public hedgeIds;
    
    event HedgeDataCreated(string indexed hedgeId, address indexed creator);
    event DecryptionVerified(string indexed hedgeId, uint32 decryptedPosition);
    
    constructor() ZamaEthereumConfig() {
    }
    
    function createHedgeData(
        string calldata hedgeId,
        string calldata hedgeStrategy,
        externalEuint32 encryptedPosition,
        bytes calldata inputProof,
        uint256 publicLeverage,
        uint256 publicCollateral,
        string calldata description
    ) external {
        require(bytes(hedgeData[hedgeId].hedgeId).length == 0, "Hedge data already exists");
        
        require(FHE.isInitialized(FHE.fromExternal(encryptedPosition, inputProof)), "Invalid encrypted input");
        
        hedgeData[hedgeId] = HedgeData({
            hedgeId: hedgeId,
            encryptedPosition: FHE.fromExternal(encryptedPosition, inputProof),
            publicLeverage: publicLeverage,
            publicCollateral: publicCollateral,
            hedgeStrategy: hedgeStrategy,
            creator: msg.sender,
            timestamp: block.timestamp,
            decryptedPosition: 0,
            isVerified: false
        });
        
        FHE.allowThis(hedgeData[hedgeId].encryptedPosition);
        
        FHE.makePubliclyDecryptable(hedgeData[hedgeId].encryptedPosition);
        
        hedgeIds.push(hedgeId);
        
        emit HedgeDataCreated(hedgeId, msg.sender);
    }
    
    function verifyDecryption(
        string calldata hedgeId, 
        bytes memory abiEncodedClearValue,
        bytes memory decryptionProof
    ) external {
        require(bytes(hedgeData[hedgeId].hedgeId).length > 0, "Hedge data does not exist");
        require(!hedgeData[hedgeId].isVerified, "Data already verified");
        
        bytes32[] memory cts = new bytes32[](1);
        cts[0] = FHE.toBytes32(hedgeData[hedgeId].encryptedPosition);
        
        FHE.checkSignatures(cts, abiEncodedClearValue, decryptionProof);
        
        uint32 decodedValue = abi.decode(abiEncodedClearValue, (uint32));
        
        hedgeData[hedgeId].decryptedPosition = decodedValue;
        hedgeData[hedgeId].isVerified = true;
        
        emit DecryptionVerified(hedgeId, decodedValue);
    }
    
    function getEncryptedPosition(string calldata hedgeId) external view returns (euint32) {
        require(bytes(hedgeData[hedgeId].hedgeId).length > 0, "Hedge data does not exist");
        return hedgeData[hedgeId].encryptedPosition;
    }
    
    function getHedgeData(string calldata hedgeId) external view returns (
        string memory hedgeStrategy,
        uint256 publicLeverage,
        uint256 publicCollateral,
        string memory description,
        address creator,
        uint256 timestamp,
        bool isVerified,
        uint32 decryptedPosition
    ) {
        require(bytes(hedgeData[hedgeId].hedgeId).length > 0, "Hedge data does not exist");
        HedgeData storage data = hedgeData[hedgeId];
        
        return (
            data.hedgeStrategy,
            data.publicLeverage,
            data.publicCollateral,
            data.hedgeStrategy,
            data.creator,
            data.timestamp,
            data.isVerified,
            data.decryptedPosition
        );
    }
    
    function getAllHedgeIds() external view returns (string[] memory) {
        return hedgeIds;
    }
    
    function isAvailable() public pure returns (bool) {
        return true;
    }
}