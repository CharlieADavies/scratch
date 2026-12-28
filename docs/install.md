# Install Vinted Brand Filter in Chrome

<a href="https://github.com/CharlieADavies/scratch/releases/latest/download/vinted-brand-filter-extension.zip"><img src="images/download-button.png" width="560" alt="Download the extension (.zip)"></a>

Red boxes in the pictures mark where to click. Where a picture has two, click them in number order. Click a picture to see it full size.

The pictures were taken on Linux in Chrome for Testing, a build of Chrome made for testing. Your address bar will not say "Chrome for Testing", and other small details may differ.

## 1. Download the zip and unzip it

**[Download vinted-brand-filter-extension.zip](https://github.com/CharlieADavies/scratch/releases/latest/download/vinted-brand-filter-extension.zip)**, or use the big button at the top of this page. The download starts straight away.

Unzip the file: on Windows, right-click it and choose **Extract All**; on a Mac, double-click it. You need the folder named `vinted-brand-filter` that has `manifest.json` directly inside it. Windows may wrap it in a second folder named after the zip; if so, use the inner one.

Put that folder somewhere it can stay. Chrome runs the extension from it, so if you later move, rename or delete the folder, the extension stops working. If that happens, repeat steps 3 and 4. The pictures leave it in Downloads.

## 2. Turn on Developer mode

Type `chrome://extensions` into Chrome's address bar and press Enter. Click the **Developer mode** switch at the top right.

<img src="images/01-developer-mode.png" width="480" alt="Chrome's Extensions page. The Developer mode switch at the top right is off and boxed in red.">

## 3. Click Load unpacked

A new row of buttons appears. Click **Load unpacked**.

<img src="images/02-load-unpacked.png" width="480" alt="The Extensions page with Developer mode on. The Load unpacked button at the top left is boxed in red.">

## 4. Choose the unzipped folder

A window opens for choosing a folder. It looks different on Windows and macOS: this one is from Linux. Go to the place where you put the `vinted-brand-filter` folder. In the picture, that means clicking **Downloads**.

<img src="images/03-open-downloads.png" width="480" alt="The folder window, titled &quot;Select the extension directory.&quot;, with Downloads in its left-hand list boxed in red.">

Click the `vinted-brand-filter` folder once to select it (1), then click **Open** (2). On Windows the button is called **Select Folder**, and on a Mac, **Select**. Choose the folder, not the zip: Chrome cannot load the zip this way.

<img src="images/04-select-folder.png" width="480" alt="The folder window showing Downloads. The vinted-brand-filter folder is selected and boxed in red as 1. The Open button at the top right is boxed in red as 2.">

If Chrome says "Manifest file is missing or unreadable", you chose the wrong folder. Click **Cancel**, click **Load unpacked** again, and choose the folder that has `manifest.json` directly inside it.

## 5. Check that it is installed

Vinted Brand Filter is now on the Extensions page, with its switch on. There is nothing to click here, and your version number may be newer than the one pictured. Leave **Developer mode** on: turning it off also turns the extension off.

<img src="images/05-extension-installed.png" width="480" alt="The Extensions page with a Vinted Brand Filter card. The switch at the bottom right of the card is on.">

## 6. Open the extension on Vinted

Go to [vinted.com](https://www.vinted.com/). On a first visit, Vinted may ask where you live: click the **X** (1) to stay on vinted.com, as in these pictures. Then answer the cookie question; the picture marks **Choose essential** (2).

<img src="images/06-first-visit.png" width="480" alt="The vinted.com home page on a first visit. The X that closes the &quot;Where do you live?&quot; window is boxed in red as 1. The Choose essential button in the cookie banner is boxed in red as 2.">

The extension also runs on Vinted's other country sites, except those for Australia, Estonia, Latvia and Slovenia.

Search for something; the pictures use "sneakers". If Vinted was already open before you installed the extension, reload the page.

Click the **Extensions** button, shaped like a puzzle piece, to the right of the address bar (1). Then click **Vinted Brand Filter** in the menu (2). If its teal funnel icon is already next to the puzzle piece, you can click that instead.

<img src="images/07-open-extension.png" width="480" alt="Search results for sneakers on vinted.com, starting with a Nike item, with the Extensions menu open. The puzzle-piece button is boxed in red as 1 and the Vinted Brand Filter entry in the menu is boxed in red as 2.">

## 7. Hide a brand

The extension opens in a small popup. **ON THIS PAGE** lists the brands on the page and how many items each one has. Click **Hide** next to a brand you do not want to see. Here it is Nike, with 24 items.

<img src="images/08-hide-brand.png" width="480" alt="The Vinted Brand Filter popup, which says &quot;No items hidden on this page&quot;. The Hide button next to Nike is boxed in red.">

The brand's items disappear from the page straight away. To bring them back, click **Unhide**.

<img src="images/09-brand-hidden.png" width="480" alt="The same search with the Nike item gone. The popup says &quot;24 items hidden on this page&quot;, Nike is crossed out with an Unhide button beside it, and Nike is listed under HIDDEN BRANDS.">

## Updating to a newer release

Download the newer zip from the [releases page](https://github.com/CharlieADavies/scratch/releases) and unzip it, then replace the old `vinted-brand-filter` folder with the new one, in the same place and with the same name. On `chrome://extensions`, click the reload icon on the Vinted Brand Filter card (the circular arrow beside its switch, shown in step 5), then reload any open Vinted pages. Your hidden brands are kept.
