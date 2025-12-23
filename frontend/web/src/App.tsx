import { ConnectButton } from '@rainbow-me/rainbowkit';
import '@rainbow-me/rainbowkit/styles.css';
import React, { useEffect, useState } from "react";
import { getContractReadOnly, getContractWithSigner } from "./components/useContract";
import "./App.css";
import { useAccount } from 'wagmi';
import { useFhevm, useEncrypt, useDecrypt } from '../fhevm-sdk/src';

interface HedgeData {
  id: number;
  name: string;
  position: string;
  hedgeRatio: string;
  timestamp: number;
  creator: string;
  publicValue1: number;
  publicValue2: number;
  isVerified?: boolean;
  decryptedValue?: number;
}

interface RiskMetrics {
  exposure: number;
  volatility: number;
  correlation: number;
  liquidity: number;
  hedgeEffectiveness: number;
}

const App: React.FC = () => {
  const { address, isConnected } = useAccount();
  const [loading, setLoading] = useState(true);
  const [hedges, setHedges] = useState<HedgeData[]>([]);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [creatingHedge, setCreatingHedge] = useState(false);
  const [transactionStatus, setTransactionStatus] = useState<{ visible: boolean; status: "pending" | "success" | "error"; message: string; }>({ 
    visible: false, 
    status: "pending" as const, 
    message: "" 
  });
  const [newHedgeData, setNewHedgeData] = useState({ name: "", position: "", leverage: "" });
  const [selectedHedge, setSelectedHedge] = useState<HedgeData | null>(null);
  const [decryptedData, setDecryptedData] = useState<{ position: number | null; leverage: number | null }>({ position: null, leverage: null });
  const [isDecrypting, setIsDecrypting] = useState(false);
  const [contractAddress, setContractAddress] = useState("");
  const [fhevmInitializing, setFhevmInitializing] = useState(false);
  const [showConnectPrompt, setShowConnectPrompt] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");
  const [filterVerified, setFilterVerified] = useState(false);

  const { status, initialize, isInitialized } = useFhevm();
  const { encrypt, isEncrypting} = useEncrypt();
  const { verifyDecryption, isDecrypting: fheIsDecrypting } = useDecrypt();

  useEffect(() => {
    const initFhevmAfterConnection = async () => {
      if (!isConnected) {
        return;
      }
      
      if (isInitialized) {
        return;
      }
      
      if (fhevmInitializing) {
        return;
      }
      
      try {
        setFhevmInitializing(true);
        console.log('Initializing FHEVM after wallet connection...');
        await initialize();
        console.log('FHEVM initialized successfully');
      } catch (error) {
        console.error('Failed to initialize FHEVM:', error);
        setTransactionStatus({ 
          visible: true, 
          status: "error", 
          message: "FHEVM initialization failed. Please check your wallet connection." 
        });
        setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      } finally {
        setFhevmInitializing(false);
      }
    };

    initFhevmAfterConnection();
  }, [isConnected, isInitialized, initialize, fhevmInitializing]);

  useEffect(() => {
    const loadDataAndContract = async () => {
      try {
        await loadData();
        if (isConnected) {
          const contract = await getContractReadOnly();
          if (contract) setContractAddress(await contract.getAddress());
        }
      } catch (error) {
        console.error('Failed to load data:', error);
      } finally {
        setLoading(false);
      }
    };

    loadDataAndContract();
  }, [isConnected]);

  const loadData = async () => {
    setIsRefreshing(true);
    try {
      const contract = await getContractReadOnly();
      if (!contract) {
        console.warn('No contract available');
        setHedges([]);
        return;
      }
      
      const businessIds = await contract.getAllBusinessIds();
      const hedgesList: HedgeData[] = [];
      
      for (const businessId of businessIds) {
        try {
          const businessData = await contract.getBusinessData(businessId);
          hedgesList.push({
            id: parseInt(businessId.replace('hedge-', '')) || Date.now(),
            name: businessData.name,
            position: businessId,
            hedgeRatio: businessId,
            timestamp: Number(businessData.timestamp),
            creator: businessData.creator,
            publicValue1: Number(businessData.publicValue1) || 0,
            publicValue2: Number(businessData.publicValue2) || 0,
            isVerified: businessData.isVerified,
            decryptedValue: Number(businessData.decryptedValue) || 0
          });
        } catch (e) {
          console.error('Error loading business data:', e);
        }
      }
      
      setHedges(hedgesList);
    } catch (e) {
      console.error('Failed to load data from blockchain:', e);
      setTransactionStatus({ 
        visible: true, 
        status: "error", 
        message: "Failed to load data from blockchain" 
      });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      setHedges([]);
    } finally { 
      setIsRefreshing(false); 
    }
  };

  const handleCreateClick = () => {
    if (!isConnected) {
      setShowConnectPrompt(true);
      setTransactionStatus({ 
        visible: true, 
        status: "error", 
        message: "Please connect your wallet to create hedges" 
      });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return;
    }
    
    if (!isInitialized || fhevmInitializing) {
      setTransactionStatus({ 
        visible: true, 
        status: "error", 
        message: "Please wait for FHEVM initialization to complete" 
      });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return;
    }
    
    setShowCreateModal(true);
  };

  const createHedge = async () => {
    if (!isConnected || !address) { 
      setTransactionStatus({ visible: true, status: "error", message: "Please connect wallet first" });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return; 
    }
    
    if (!isInitialized) {
      setTransactionStatus({ 
        visible: true, 
        status: "error", 
        message: "FHEVM not initialized. Please try again." 
      });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return;
    }
    
    setCreatingHedge(true);
    setTransactionStatus({ visible: true, status: "pending", message: "Creating hedge with Zama FHE..." });
    
    try {
      const contract = await getContractWithSigner();
      if (!contract) throw new Error("Failed to get contract with signer");
      
      const positionValue = parseInt(newHedgeData.position) || 0;
      const businessId = `hedge-${Date.now()}`;
      
      const encryptedResult = await encrypt(contractAddress, address, positionValue);
      
      const tx = await contract.createBusinessData(
        businessId,
        newHedgeData.name,
        encryptedResult.encryptedData,
        encryptedResult.proof,
        parseInt(newHedgeData.leverage) || 0,
        0,
        "Portfolio Hedge Position"
      );
      
      setTransactionStatus({ visible: true, status: "pending", message: "Waiting for transaction confirmation..." });
      await tx.wait();
      
      setTransactionStatus({ visible: true, status: "success", message: "Hedge created successfully!" });
      setTimeout(() => {
        setTransactionStatus({ visible: false, status: "pending", message: "" });
      }, 2000);
      
      await loadData();
      setShowCreateModal(false);
      setNewHedgeData({ name: "", position: "", leverage: "" });
    } catch (e: any) {
      const errorMessage = e.message?.includes("user rejected transaction") 
        ? "Transaction rejected by user" 
        : "Submission failed: " + (e.message || "Unknown error");
      setTransactionStatus({ visible: true, status: "error", message: errorMessage });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
    } finally { 
      setCreatingHedge(false); 
    }
  };

  const handleDecryptClick = async (businessId: string) => {
    if (!isConnected) {
      setShowConnectPrompt(true);
      setTransactionStatus({ 
        visible: true, 
        status: "error", 
        message: "Please connect your wallet to decrypt data" 
      });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return null;
    }
    
    if (!isInitialized) {
      setTransactionStatus({ 
        visible: true, 
        status: "error", 
        message: "FHEVM not initialized. Please wait for initialization to complete." 
      });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return null;
    }
    
    return await decryptData(businessId);
  };

  const decryptData = async (businessId: string): Promise<number | null> => {
    if (!isConnected || !address) { 
      setTransactionStatus({ visible: true, status: "error", message: "Please connect wallet first" });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return null; 
    }
    
    setIsDecrypting(true);
    try {
      const contractRead = await getContractReadOnly();
      if (!contractRead) return null;
      
      const businessData = await contractRead.getBusinessData(businessId);
      if (businessData.isVerified) {
        const storedValue = Number(businessData.decryptedValue) || 0;
        
        setTransactionStatus({ 
          visible: true, 
          status: "success", 
          message: "Data already verified on-chain" 
        });
        setTimeout(() => {
          setTransactionStatus({ visible: false, status: "pending", message: "" });
        }, 2000);
        
        return storedValue;
      }
      
      const contractWrite = await getContractWithSigner();
      if (!contractWrite) return null;
      
      const encryptedValueHandle = await contractRead.getEncryptedValue(businessId);
      
      const result = await verifyDecryption(
        [encryptedValueHandle],
        contractAddress,
        (abiEncodedClearValues: string, decryptionProof: string) => 
          contractWrite.verifyDecryption(businessId, abiEncodedClearValues, decryptionProof)
      );
      
      setTransactionStatus({ visible: true, status: "pending", message: "Verifying decryption on-chain..." });
      
      const clearValue = result.decryptionResult.clearValues[encryptedValueHandle];
      
      await loadData();
      
      setTransactionStatus({ visible: true, status: "success", message: "Data decrypted and verified successfully!" });
      setTimeout(() => {
        setTransactionStatus({ visible: false, status: "pending", message: "" });
      }, 2000);
      
      return Number(clearValue);
      
    } catch (e: any) { 
      if (e.message?.includes("Data already verified")) {
        setTransactionStatus({ 
          visible: true, 
          status: "success", 
          message: "Data is already verified on-chain" 
        });
        setTimeout(() => {
          setTransactionStatus({ visible: false, status: "pending", message: "" });
        }, 2000);
        
        await loadData();
        return null;
      }
      
      setTransactionStatus({ 
        visible: true, 
        status: "error", 
        message: "Decryption failed: " + (e.message || "Unknown error") 
      });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return null; 
    } finally { 
      setIsDecrypting(false); 
    }
  };

  const analyzeRisk = (hedge: HedgeData, decryptedPosition: number | null, decryptedLeverage: number | null): RiskMetrics => {
    const position = hedge.isVerified ? (hedge.decryptedValue || 0) : (decryptedPosition || hedge.publicValue1 || 5);
    const leverage = hedge.publicValue1 || 5;
    
    const baseExposure = Math.min(100, Math.round((position * 0.3 + leverage * 0.7) * 10));
    const timeFactor = Math.max(0.7, Math.min(1.3, 1 - (Date.now()/1000 - hedge.timestamp) / (60 * 60 * 24 * 30)));
    const exposure = Math.round(baseExposure * timeFactor);
    
    const volatility = Math.round(position * 0.8 + leverage * 0.2);
    const correlation = Math.round(leverage * 8 + Math.log(position + 1) * 2);
    
    const liquidity = Math.max(10, Math.min(90, 100 - (position * 0.1 + leverage * 5)));
    const hedgeEffectiveness = Math.min(95, Math.round((position * 0.4 + leverage * 0.6) * 12));

    return {
      exposure,
      volatility,
      correlation,
      liquidity,
      hedgeEffectiveness
    };
  };

  const filteredHedges = hedges.filter(hedge => {
    const matchesSearch = hedge.name.toLowerCase().includes(searchTerm.toLowerCase()) || 
                         hedge.creator.toLowerCase().includes(searchTerm.toLowerCase());
    const matchesFilter = !filterVerified || hedge.isVerified;
    return matchesSearch && matchesFilter;
  });

  const renderDashboard = () => {
    const totalHedges = hedges.length;
    const verifiedHedges = hedges.filter(m => m.isVerified).length;
    const avgLeverage = hedges.length > 0 
      ? hedges.reduce((sum, m) => sum + m.publicValue1, 0) / hedges.length 
      : 0;
    
    const recentHedges = hedges.filter(m => 
      Date.now()/1000 - m.timestamp < 60 * 60 * 24 * 7
    ).length;

    return (
      <div className="dashboard-panels">
        <div className="panel metal-panel">
          <h3>Total Hedges</h3>
          <div className="stat-value">{totalHedges}</div>
          <div className="stat-trend">+{recentHedges} this week</div>
        </div>
        
        <div className="panel metal-panel">
          <h3>Verified Positions</h3>
          <div className="stat-value">{verifiedHedges}/{totalHedges}</div>
          <div className="stat-trend">FHE Verified</div>
        </div>
        
        <div className="panel metal-panel">
          <h3>Avg Leverage</h3>
          <div className="stat-value">{avgLeverage.toFixed(1)}x</div>
          <div className="stat-trend">Position Protected</div>
        </div>
      </div>
    );
  };

  const renderRiskChart = (hedge: HedgeData, decryptedPosition: number | null, decryptedLeverage: number | null) => {
    const analysis = analyzeRisk(hedge, decryptedPosition, decryptedLeverage);
    
    return (
      <div className="analysis-chart">
        <div className="chart-row">
          <div className="chart-label">Exposure Level</div>
          <div className="chart-bar">
            <div 
              className="bar-fill" 
              style={{ width: `${analysis.exposure}%` }}
            >
              <span className="bar-value">{analysis.exposure}</span>
            </div>
          </div>
        </div>
        <div className="chart-row">
          <div className="chart-label">Volatility</div>
          <div className="chart-bar">
            <div 
              className="bar-fill" 
              style={{ width: `${Math.min(100, analysis.volatility)}%` }}
            >
              <span className="bar-value">{analysis.volatility}</span>
            </div>
          </div>
        </div>
        <div className="chart-row">
          <div className="chart-label">Correlation</div>
          <div className="chart-bar">
            <div 
              className="bar-fill" 
              style={{ width: `${analysis.correlation}%` }}
            >
              <span className="bar-value">{analysis.correlation}</span>
            </div>
          </div>
        </div>
        <div className="chart-row">
          <div className="chart-label">Liquidity Risk</div>
          <div className="chart-bar">
            <div 
              className="bar-fill risk" 
              style={{ width: `${analysis.liquidity}%` }}
            >
              <span className="bar-value">{analysis.liquidity}</span>
            </div>
          </div>
        </div>
        <div className="chart-row">
          <div className="chart-label">Hedge Effectiveness</div>
          <div className="chart-bar">
            <div 
              className="bar-fill growth" 
              style={{ width: `${analysis.hedgeEffectiveness}%` }}
            >
              <span className="bar-value">{analysis.hedgeEffectiveness}</span>
            </div>
          </div>
        </div>
      </div>
    );
  };

  const renderFHEFlow = () => {
    return (
      <div className="fhe-flow">
        <div className="flow-step">
          <div className="step-icon">1</div>
          <div className="step-content">
            <h4>Position Encryption</h4>
            <p>Portfolio data encrypted with Zama FHE 🔐</p>
          </div>
        </div>
        <div className="flow-arrow">→</div>
        <div className="flow-step">
          <div className="step-icon">2</div>
          <div className="step-content">
            <h4>On-chain Storage</h4>
            <p>Encrypted positions stored securely on blockchain</p>
          </div>
        </div>
        <div className="flow-arrow">→</div>
        <div className="flow-step">
          <div className="step-icon">3</div>
          <div className="step-content">
            <h4>Homomorphic Computation</h4>
            <p>FHE calculations compute hedge ratios privately</p>
          </div>
        </div>
        <div className="flow-arrow">→</div>
        <div className="flow-step">
          <div className="step-icon">4</div>
          <div className="step-content">
            <h4>Decryption Verification</h4>
            <p>Proof submission validates computations</p>
          </div>
        </div>
      </div>
    );
  };

  if (loading) return (
    <div className="loading-screen">
      <div className="fhe-spinner"></div>
      <p>Loading confidential hedge system...</p>
    </div>
  );

  return (
    <div className="app-container">
      <header className="app-header">
        <div className="logo">
          <h1>HedgeFHE</h1>
          <p>Confidential Automated Portfolio Hedge Tool</p>
        </div>
        
        <div className="header-actions">
          <button 
            onClick={handleCreateClick} 
            className={`create-btn ${!isConnected || !isInitialized ? 'disabled' : ''}`}
            title={!isConnected ? "Connect wallet to create" : !isInitialized ? "FHEVM initializing..." : ""}
          >
            + New Hedge Position
          </button>
          <div className="wallet-connect-wrapper">
            <ConnectButton accountStatus="address" chainStatus="icon" showBalance={false}/>
          </div>
        </div>
      </header>
      
      {!isConnected && (
        <div className="connection-banner">
          <div className="banner-content">
            <span className="banner-icon">🔐</span>
            <div className="banner-text">
              <strong>Connect Your Wallet</strong> to initialize FHE SDK and enable confidential hedging
            </div>
            <button 
              className="banner-close" 
              onClick={() => setShowConnectPrompt(false)}
            >
              ×
            </button>
          </div>
        </div>
      )}
      
      {showConnectPrompt && (
        <div className="modal-overlay">
          <div className="connect-prompt-modal">
            <div className="modal-header">
              <h2>Connect Wallet Required</h2>
              <button onClick={() => setShowConnectPrompt(false)} className="close-modal">&times;</button>
            </div>
            
            <div className="modal-body">
              <div className="connect-icon">🔐</div>
              <h3>Wallet Connection Required</h3>
              <p>To perform this action, you need to:</p>
              
              <div className="connect-steps">
                <div className="step">
                  <div className="step-number">1</div>
                  <div className="step-content">
                    <h4>Connect Your Wallet</h4>
                    <p>Connect your wallet using the button in the top right corner</p>
                  </div>
                </div>
                
                <div className="step">
                  <div className="step-number">2</div>
                  <div className="step-content">
                    <h4>Initialize FHE SDK</h4>
                    <p>FHEVM will automatically initialize after wallet connection</p>
                  </div>
                </div>
                
                <div className="step">
                  <div className="step-number">3</div>
                  <div className="step-content">
                    <h4>Start Hedging</h4>
                    <p>Create new positions or decrypt confidential data</p>
                  </div>
                </div>
              </div>
              
              <div className="wallet-connect-center">
                <ConnectButton accountStatus="address" chainStatus="icon" showBalance={false}/>
              </div>
            </div>
            
            <div className="modal-footer">
              <button onClick={() => setShowConnectPrompt(false)} className="cancel-btn">Cancel</button>
            </div>
          </div>
        </div>
      )}
      
      <div className="main-content-container">
        <div className="dashboard-section">
          <h2>Portfolio Dashboard</h2>
          {renderDashboard()}
          
          <div className="panel metal-panel full-width">
            <h3>FHE 🔐 Confidential Hedging Flow</h3>
            {renderFHEFlow()}
            {!isConnected && (
              <div className="fhe-requirements">
                <div className="requirement-item">
                  <span className="requirement-icon">⚠️</span>
                  <span className="requirement-text">Wallet connection required for FHE operations</span>
                </div>
              </div>
            )}
          </div>
        </div>
        
        <div className="proposals-section">
          <div className="section-header">
            <h2>Active Hedge Positions</h2>
            <div className="header-actions">
              <div className="search-filter">
                <input 
                  type="text" 
                  placeholder="Search positions..." 
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="search-input"
                />
                <label className="filter-toggle">
                  <input 
                    type="checkbox" 
                    checked={filterVerified}
                    onChange={(e) => setFilterVerified(e.target.checked)}
                  />
                  Show Verified Only
                </label>
              </div>
              <button 
                onClick={loadData} 
                className="refresh-btn" 
                disabled={isRefreshing}
              >
                {isRefreshing ? "Refreshing..." : "Refresh"}
              </button>
            </div>
          </div>
          
          {!isConnected && (
            <div className="view-only-notice">
              <div className="notice-icon">👀</div>
              <div className="notice-content">
                <h4>View Only Mode</h4>
                <p>You are viewing data in read-only mode. Connect your wallet to enable:</p>
                <ul>
                  <li>• Creating new hedge positions with FHE encryption</li>
                  <li>• Decrypting and verifying confidential data</li>
                  <li>• Full interactive risk analysis</li>
                </ul>
              </div>
            </div>
          )}
          
          <div className="proposals-list">
            {filteredHedges.length === 0 ? (
              <div className="no-proposals">
                <p>No hedge positions found</p>
                <button 
                  className={`create-btn ${!isConnected || !isInitialized ? 'disabled' : ''}`}
                  onClick={handleCreateClick}
                  title={!isConnected ? "Connect wallet to create" : !isInitialized ? "FHEVM initializing..." : ""}
                >
                  {!isConnected ? "Connect Wallet to Create" : "Create First Position"}
                </button>
              </div>
            ) : filteredHedges.map((hedge, index) => (
              <div 
                className={`proposal-item ${selectedHedge?.id === hedge.id ? "selected" : ""} ${hedge.isVerified ? "verified" : ""}`} 
                key={index}
                onClick={() => setSelectedHedge(hedge)}
              >
                <div className="proposal-title">{hedge.name}</div>
                <div className="proposal-meta">
                  <span>Leverage: {hedge.publicValue1}x</span>
                  <span>Created: {new Date(hedge.timestamp * 1000).toLocaleDateString()}</span>
                </div>
                <div className="proposal-status">
                  Status: {hedge.isVerified ? "✅ On-chain Verified" : "🔓 Ready for Verification"}
                  {hedge.isVerified && hedge.decryptedValue && (
                    <span className="verified-amount">Position: {hedge.decryptedValue}</span>
                  )}
                </div>
                <div className="proposal-creator">Creator: {hedge.creator.substring(0, 6)}...{hedge.creator.substring(38)}</div>
              </div>
            ))}
          </div>
        </div>
      </div>
      
      {showCreateModal && (
        <ModalCreateHedge 
          onSubmit={createHedge} 
          onClose={() => setShowCreateModal(false)} 
          creating={creatingHedge} 
          hedgeData={newHedgeData} 
          setHedgeData={setNewHedgeData}
          isEncrypting={isEncrypting}
        />
      )}
      
      {selectedHedge && (
        <HedgeDetailModal 
          hedge={selectedHedge} 
          onClose={() => { 
            setSelectedHedge(null); 
            setDecryptedData({ position: null, leverage: null }); 
          }} 
          decryptedData={decryptedData} 
          setDecryptedData={setDecryptedData} 
          isDecrypting={isDecrypting || fheIsDecrypting} 
          decryptData={() => handleDecryptClick(selectedHedge.position)}
          renderRiskChart={renderRiskChart}
          isConnected={isConnected}
          isFhevmInitialized={isInitialized && !fhevmInitializing}
        />
      )}
      
      {transactionStatus.visible && (
        <div className="transaction-modal">
          <div className="transaction-content">
            <div className={`transaction-icon ${transactionStatus.status}`}>
              {transactionStatus.status === "pending" && <div className="fhe-spinner"></div>}
              {transactionStatus.status === "success" && <div className="success-icon">✓</div>}
              {transactionStatus.status === "error" && <div className="error-icon">✗</div>}
            </div>
            <div className="transaction-message">{transactionStatus.message}</div>
          </div>
        </div>
      )}
    </div>
  );
};

const ModalCreateHedge: React.FC<{
  onSubmit: () => void; 
  onClose: () => void; 
  creating: boolean;
  hedgeData: any;
  setHedgeData: (data: any) => void;
  isEncrypting: boolean;
}> = ({ onSubmit, onClose, creating, hedgeData, setHedgeData, isEncrypting }) => {
  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const { name, value } = e.target;
    if (name === 'position') {
      const intValue = value.replace(/[^\d]/g, '');
      setHedgeData({ ...hedgeData, [name]: intValue });
    } else {
      setHedgeData({ ...hedgeData, [name]: value });
    }
  };

  return (
    <div className="modal-overlay">
      <div className="create-hedge-modal">
        <div className="modal-header">
          <h2>New Hedge Position</h2>
          <button onClick={onClose} className="close-modal">&times;</button>
        </div>
        
        <div className="modal-body">
          <div className="fhe-notice">
            <strong>FHE 🔐 Encryption</strong>
            <p>Position size will be encrypted with Zama FHE 🔐 (Integer only)</p>
          </div>
          
          <div className="form-group">
            <label>Position Name *</label>
            <input 
              type="text" 
              name="name" 
              value={hedgeData.name} 
              onChange={handleChange} 
              placeholder="Enter position name..." 
            />
          </div>
          
          <div className="form-group">
            <label>Position Size (Integer only) *</label>
            <input 
              type="number" 
              name="position" 
              value={hedgeData.position} 
              onChange={handleChange} 
              placeholder="Enter position size..." 
              step="1"
              min="0"
            />
            <div className="data-type-label">FHE Encrypted Integer</div>
          </div>
          
          <div className="form-group">
            <label>Leverage Ratio (1-10) *</label>
            <input 
              type="number" 
              min="1" 
              max="10" 
              name="leverage" 
              value={hedgeData.leverage} 
              onChange={handleChange} 
              placeholder="Enter leverage..." 
            />
            <div className="data-type-label">Public Data</div>
          </div>
        </div>
        
        <div className="modal-footer">
          <button onClick={onClose} className="cancel-btn">Cancel</button>
          <button 
            onClick={onSubmit} 
            disabled={creating || isEncrypting || !hedgeData.name || !hedgeData.position || !hedgeData.leverage} 
            className="submit-btn"
          >
            {creating || isEncrypting ? "Encrypting and Creating..." : "Create Position"}
          </button>
        </div>
      </div>
    </div>
  );
};

const HedgeDetailModal: React.FC<{
  hedge: HedgeData;
  onClose: () => void;
  decryptedData: { position: number | null; leverage: number | null };
  setDecryptedData: (value: { position: number | null; leverage: number | null }) => void;
  isDecrypting: boolean;
  decryptData: () => Promise<number | null>;
  renderRiskChart: (hedge: HedgeData, decryptedPosition: number | null, decryptedLeverage: number | null) => React.ReactNode;
  isConnected: boolean;
  isFhevmInitialized: boolean;
}> = ({ hedge, onClose, decryptedData, setDecryptedData, isDecrypting, decryptData, renderRiskChart, isConnected, isFhevmInitialized }) => {
  const handleDecrypt = async () => {
    if (!isConnected) {
      return;
    }
    
    if (!isFhevmInitialized) {
      return;
    }
    
    if (decryptedData.position !== null) { 
      setDecryptedData({ position: null, leverage: null }); 
      return; 
    }
    
    const decrypted = await decryptData();
    if (decrypted !== null) {
      setDecryptedData({ position: decrypted, leverage: decrypted });
    }
  };

  return (
    <div className="modal-overlay">
      <div className="hedge-detail-modal">
        <div className="modal-header">
          <h2>Hedge Position Details</h2>
          <button onClick={onClose} className="close-modal">&times;</button>
        </div>
        
        <div className="modal-body">
          <div className="hedge-info">
            <div className="info-item">
              <span>Position Name:</span>
              <strong>{hedge.name}</strong>
            </div>
            <div className="info-item">
              <span>Creator:</span>
              <strong>{hedge.creator.substring(0, 6)}...{hedge.creator.substring(38)}</strong>
            </div>
            <div className="info-item">
              <span>Date Created:</span>
              <strong>{new Date(hedge.timestamp * 1000).toLocaleDateString()}</strong>
            </div>
            <div className="info-item">
              <span>Public Leverage:</span>
              <strong>{hedge.publicValue1}x</strong>
            </div>
          </div>
          
          <div className="data-section">
            <h3>Encrypted Position Data</h3>
            
            <div className="data-row">
              <div className="data-label">Position Size:</div>
              <div className="data-value">
                {hedge.isVerified && hedge.decryptedValue ? 
                  `${hedge.decryptedValue} (On-chain Verified)` : 
                  decryptedData.position !== null ? 
                  `${decryptedData.position} (Locally Decrypted)` : 
                  "🔒 FHE Encrypted Integer"
                }
              </div>
              {!isConnected ? (
                <button 
                  className="decrypt-btn disabled"
                  title="Connect wallet to decrypt"
                >
                  🔐 Connect to Decrypt
                </button>
              ) : !isFhevmInitialized ? (
                <button 
                  className="decrypt-btn disabled"
                  title="FHEVM initializing..."
                >
                  ⏳ Initializing...
                </button>
              ) : (
                <button 
                  className={`decrypt-btn ${(hedge.isVerified || decryptedData.position !== null) ? 'decrypted' : ''}`}
                  onClick={handleDecrypt} 
                  disabled={isDecrypting}
                >
                  {isDecrypting ? (
                    "🔓 Verifying..."
                  ) : hedge.isVerified ? (
                    "✅ Verified"
                  ) : decryptedData.position !== null ? (
                    "🔄 Re-verify"
                  ) : (
                    "🔓 Verify Decryption"
                  )}
                </button>
              )}
            </div>
            
            <div className="fhe-info">
              <div className="fhe-icon">🔐</div>
              <div>
                <strong>FHE 🔐 Confidential Computation</strong>
                <p>Position size encrypted on-chain. Click "Verify Decryption" to perform offline decryption and on-chain verification using FHE.checkSignatures.</p>
                {!isConnected && (
                  <p className="fhe-warning">⚠️ Wallet connection required for decryption</p>
                )}
                {isConnected && !isFhevmInitialized && (
                  <p className="fhe-warning">⚠️ FHEVM initialization in progress...</p>
                )}
              </div>
            </div>
          </div>
          
          {(hedge.isVerified || decryptedData.position !== null) && (
            <div className="analysis-section">
              <h3>Real-time Risk Analysis</h3>
              {renderRiskChart(
                hedge, 
                hedge.isVerified ? hedge.decryptedValue || null : decryptedData.position, 
                null
              )}
              
              <div className="decrypted-values">
                <div className="value-item">
                  <span>Position Size:</span>
                  <strong>
                    {hedge.isVerified ? 
                      `${hedge.decryptedValue} (On-chain Verified)` : 
                      `${decryptedData.position} (Locally Decrypted)`
                    }
                  </strong>
                  <span className={`data-badge ${hedge.isVerified ? 'verified' : 'local'}`}>
                    {hedge.isVerified ? 'On-chain Verified' : 'Local Decryption'}
                  </span>
                </div>
                <div className="value-item">
                  <span>Leverage Ratio:</span>
                  <strong>{hedge.publicValue1}x</strong>
                  <span className="data-badge public">Public Data</span>
                </div>
              </div>
            </div>
          )}
        </div>
        
        <div className="modal-footer">
          <button onClick={onClose} className="close-btn">Close</button>
          {!hedge.isVerified && isConnected && isFhevmInitialized && (
            <button 
              onClick={handleDecrypt} 
              disabled={isDecrypting}
              className="verify-btn"
            >
              {isDecrypting ? "Verifying on-chain..." : "Verify on-chain"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

export default App;