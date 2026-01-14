import React from 'react';
import { Camera, Box, Move3D } from 'lucide-react';

const Layout = ({ activeTab, onTabChange, children }) => {
    return (
        <div className="app-layout">
            {/* Sidebar */}
            <aside className="sidebar">
                <div className="sidebar-logo">
                    <Camera />
                    <span>VGGT Demo</span>
                </div>

                <nav className="sidebar-nav">
                    <button
                        onClick={() => onTabChange('realtime')}
                        className={`nav-button ${activeTab === 'realtime' ? 'active' : ''}`}
                    >
                        <Camera />
                        <span>Real-time Depth</span>
                    </button>

                    <button
                        onClick={() => onTabChange('scanner')}
                        className={`nav-button ${activeTab === 'scanner' ? 'active' : ''}`}
                    >
                        <Box />
                        <span>3D Scanner</span>
                    </button>

                    <button
                        onClick={() => onTabChange('ar')}
                        className={`nav-button ${activeTab === 'ar' ? 'active' : ''}`}
                    >
                        <Move3D />
                        <span>AR Viewer</span>
                    </button>
                </nav>

                <div className="sidebar-footer">
                    Powered by Meta VGGT-1B
                </div>
            </aside>

            {/* Main Content */}
            <main className="main-content">
                {children}
            </main>
        </div>
    );
};

export default Layout;
