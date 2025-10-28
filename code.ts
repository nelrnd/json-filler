// Show the plugin UI
figma.showUI(__html__, { width: 400, height: 300 });

// Helper function to get nested value from object using dot notation
function getNestedValue(obj: any, path: string): any {
  const keys = path.split('.');
  let current = obj;
  
  for (const key of keys) {
    if (current && typeof current === 'object' && key in current) {
      current = current[key];
    } else {
      return undefined;
    }
  }
  
  return current;
}

// Helper function to find all text nodes within a node
function findTextNodes(node: SceneNode): TextNode[] {
  const textNodes: TextNode[] = [];
  
  if (node.type === 'TEXT') {
    textNodes.push(node);
  }
  
  if ('children' in node) {
    for (const child of node.children) {
      textNodes.push(...findTextNodes(child));
    }
  }
  
  return textNodes;
}

// Handle messages from the UI
figma.ui.onmessage = async (msg) => {
  if (msg.type === 'populate-data') {
    try {
      const jsonData = msg.data;
      const selection = figma.currentPage.selection;
      
      // Check if something is selected
      if (selection.length === 0) {
        figma.ui.postMessage({
          type: 'error',
          message: 'Please select a frame or element first.'
        });
        return;
      }
      
      let totalUpdated = 0;
      let totalSkipped = 0;
      const skippedLayers: string[] = [];
      
      // Process each selected node
      for (const node of selection) {
        const textNodes = findTextNodes(node);
        
        // Load fonts for all text nodes first
        const fontsToLoad = new Set<string>();
        for (const textNode of textNodes) {
          await figma.loadFontAsync(textNode.fontName as FontName);
        }
        
        // Update text content based on layer names
        for (const textNode of textNodes) {
          const layerName = textNode.name;
          const value = getNestedValue(jsonData, layerName);
          
          if (value !== undefined) {
            // Convert value to string
            let textValue = '';
            if (typeof value === 'object') {
              textValue = JSON.stringify(value, null, 2);
            } else {
              textValue = String(value);
            }
            
            // Update the text content (NOT the layer name)
            textNode.characters = textValue;
            totalUpdated++;
          } else {
            totalSkipped++;
            skippedLayers.push(layerName);
          }
        }
      }
      
      // Send success message with stats
      let message = `Successfully updated ${totalUpdated} text layer(s).`;
      if (totalSkipped > 0) {
        message += ` Skipped ${totalSkipped} layer(s) with no matching JSON field.`;
      }
      
      figma.ui.postMessage({
        type: 'success',
        message: message,
        skippedLayers: skippedLayers.length > 0 ? skippedLayers : null
      });
      
    } catch (error: any) {
      figma.ui.postMessage({
        type: 'error',
        message: `Error: ${error.message}`
      });
    }
  }
  
  if (msg.type === 'cancel') {
    figma.closePlugin();
  }
};