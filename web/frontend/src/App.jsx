import React, { useState } from 'react';
import Layout from './components/Layout';
import DepthStream from './components/DepthStream';
import Scanner3D from './components/Scanner3D';
import ARViewer from './components/ARViewer';

function App() {
  const [activeTab, setActiveTab] = useState('realtime');

  const renderContent = () => {
    switch (activeTab) {
      case 'realtime':
        return <DepthStream />;
      case 'scanner':
        return <Scanner3D />;
      case 'ar':
        return <ARViewer />;
      default:
        return <DepthStream />;
    }
  };

  return (
    <Layout activeTab={activeTab} onTabChange={setActiveTab}>
      {renderContent()}
    </Layout>
  );
}

export default App;
