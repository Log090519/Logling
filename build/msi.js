'use strict';
// msi 설치 마법사: 첫 화면에서 언어를 고르고, 마지막 화면에서 Claude Code에 연결할지 묻는다.
// msi는 한 언어만 담을 수 있어, 화면 문구를 모두 속성([T_이름])으로 바꾸고 언어를 고를 때 채운다.
// 앱이 업데이트할 때는 지금 설정을 넘기며 LOGLINGUPDATE=1로 부른다 (lib/update.js). 묻지 않고 바로 설치한 뒤 마지막 화면만 보여준다.
const fs = require('fs');
const path = require('path');

// WixUI 문구 이름: [영어, 한국어, 글꼴]. electron-builder 템플릿이 쓰는 화면에 나오는 것만 있다.
const BIG = 'WixUI_Font_Bigger';
const HEAD = 'WixUI_Font_Title';
const BOLD = 'WixUI_Font_Emphasized';
const TEXT = {
  WixUIBack: ['&Back', '뒤로(&B)'],
  WixUINext: ['&Next', '다음(&N)'],
  WixUICancel: ['Cancel', '취소'],
  WixUIFinish: ['&Finish', '마침(&F)'],
  WixUIRetry: ['&Retry', '다시 시도(&R)'],
  WixUIIgnore: ['&Ignore', '무시(&I)'],
  WixUIYes: ['&Yes', '예(&Y)'],
  WixUINo: ['&No', '아니요(&N)'],
  WixUIOK: ['OK', '확인'],
  WelcomeDlgTitle: ['Welcome to the Logling Setup Wizard', 'Logling 설치 마법사', BIG],
  WelcomeDlgDescription: ['This will install Logling on your computer. Click Next to continue or Cancel to exit.', '이 컴퓨터에 Logling을 설치합니다. 계속하려면 [다음], 그만두려면 [취소]를 누르세요.'],
  InstallScopeDlgTitle: ['Installation Scope', '설치 범위', HEAD],
  InstallScopeDlgDescription: ['Choose who can use Logling', 'Logling을 사용할 사람을 고르세요'],
  InstallScopeDlgPerUser: ['Install &just for me', '나만 사용(&J)', BOLD],
  InstallScopeDlgPerUserDescription: ['Installs Logling for your account only. Administrator rights are not needed.', '내 계정에만 설치합니다. 관리자 권한이 필요 없습니다.'],
  InstallScopeDlgPerMachine: ['Install for all users of this &machine', '이 컴퓨터의 모든 사용자(&M)', BOLD],
  InstallScopeDlgPerMachineDescription: ['Installs Logling for everyone and lets you change the folder. Administrator rights are needed.', '모든 사용자가 쓸 수 있게 설치하며 폴더를 바꿀 수 있습니다. 관리자 권한이 필요합니다.'],
  InstallDirDlgTitle: ['Destination Folder', '설치 폴더', HEAD],
  InstallDirDlgDescription: ['Click Next to use this folder or Change to choose another.', '이 폴더에 설치하려면 [다음], 바꾸려면 [변경]을 누르세요.'],
  InstallDirDlgFolderLabel: ['Install Logling to:', 'Logling을 설치할 위치:'],
  InstallDirDlgChange: ['&Change...', '변경(&C)...'],
  BrowseDlgTitle: ['Change destination folder', '설치 폴더 변경', HEAD],
  BrowseDlgDescription: ['Browse to the destination folder', '설치할 폴더를 찾으세요'],
  BrowseDlgComboLabel: ['&Look in:', '찾는 위치(&L):'],
  BrowseDlgPathLabel: ['&Folder name:', '폴더 이름(&F):'],
  InvalidDirDlgText: ['The folder must be on a local hard drive.', '이 컴퓨터의 하드 드라이브에 있는 폴더여야 합니다.'],
  VerifyReadyDlgInstallTitle: ['Ready to install Logling', 'Logling 설치 준비 완료', HEAD],
  VerifyReadyDlgInstallText: ['Click Install to begin, or Back to change your choices.', '설치하려면 [설치], 선택을 바꾸려면 [뒤로]를 누르세요.'],
  VerifyReadyDlgInstall: ['&Install', '설치(&I)'],
  VerifyReadyDlgRepairTitle: ['Ready to repair Logling', 'Logling 복구 준비 완료', HEAD],
  VerifyReadyDlgRepairText: ['Click Repair to begin, or Back to change your choices.', '복구하려면 [복구], 선택을 바꾸려면 [뒤로]를 누르세요.'],
  VerifyReadyDlgRepair: ['Re&pair', '복구(&P)'],
  VerifyReadyDlgRemoveTitle: ['Ready to remove Logling', 'Logling 제거 준비 완료', HEAD],
  VerifyReadyDlgRemoveText: ['Click Remove to begin, or Back to change your choices.', '제거하려면 [제거], 선택을 바꾸려면 [뒤로]를 누르세요.'],
  VerifyReadyDlgRemove: ['&Remove', '제거(&R)'],
  ProgressDlgTitleInstalling: ['Installing Logling', 'Logling 설치 중', HEAD],
  ProgressDlgTextInstalling: ['Please wait while Logling is installed.', 'Logling을 설치하는 동안 잠시 기다려 주세요.'],
  ProgressDlgTitleRepairing: ['Repairing Logling', 'Logling 복구 중', HEAD],
  ProgressDlgTextRepairing: ['Please wait while Logling is repaired.', 'Logling을 복구하는 동안 잠시 기다려 주세요.'],
  ProgressDlgTitleRemoving: ['Removing Logling', 'Logling 제거 중', HEAD],
  ProgressDlgTextRemoving: ['Please wait while Logling is removed.', 'Logling을 제거하는 동안 잠시 기다려 주세요.'],
  MaintenanceWelcomeDlgTitle: ['Welcome to the Logling Setup Wizard', 'Logling 설치 마법사', BIG],
  MaintenanceWelcomeDlgDescription: ['You can repair or remove Logling. Click Next to continue or Cancel to exit.', 'Logling을 복구하거나 제거할 수 있습니다. 계속하려면 [다음], 그만두려면 [취소]를 누르세요.'],
  MaintenanceTypeDlgTitle: ['Repair or remove Logling', 'Logling 복구 또는 제거', HEAD],
  MaintenanceTypeDlgDescription: ['Select what you want to do.', '원하는 작업을 고르세요.'],
  MaintenanceTypeDlgChangeButton: ['&Change', '변경(&C)'],
  MaintenanceTypeDlgChangeDisabledText: ['Logling has no features to change.', 'Logling에는 변경할 구성 요소가 없습니다.'],
  MaintenanceTypeDlgRepairButton: ['Re&pair', '복구(&P)'],
  MaintenanceTypeDlgRepairText: ['Restores missing or damaged files and shortcuts.', '없어지거나 손상된 파일과 바로 가기를 되살립니다.'],
  MaintenanceTypeDlgRemoveButton: ['&Remove', '제거(&R)'],
  MaintenanceTypeDlgRemoveText: ['Removes Logling from your computer.', '이 컴퓨터에서 Logling을 제거합니다.'],
  ResumeDlgTitle: ['Resuming the Logling Setup Wizard', 'Logling 설치 계속', BIG],
  ResumeDlgDescription: ['This will finish installing Logling. Click Install to continue or Cancel to exit.', 'Logling 설치를 마칩니다. 계속하려면 [설치], 그만두려면 [취소]를 누르세요.'],
  ResumeDlgInstall: ['&Install', '설치(&I)'],
  CancelDlgText: ['Are you sure you want to cancel?', '정말 취소할까요?'],
  WaitForCostingDlgText: ['Please wait while the required disk space is calculated.', '필요한 디스크 공간을 계산하는 동안 잠시 기다려 주세요.'],
  WaitForCostingDlgReturn: ['&Return', '돌아가기(&R)'],
  UserExitTitle: ['Logling setup was cancelled', 'Logling 설치를 취소했습니다', BIG],
  UserExitDescription1: ['Nothing was changed. Run the setup again whenever you want to install Logling.', '바뀐 것은 없습니다. 설치하려면 언제든 다시 실행하세요.'],
  UserExitDescription2: ['Click Finish to exit.', '[마침]을 누르면 끝납니다.'],
  FatalErrorTitle: ['Logling setup failed', 'Logling을 설치하지 못했습니다', BIG],
  FatalErrorDescription1: ['An error stopped the setup and nothing was changed. Please try again later.', '오류가 나서 설치를 멈췄고, 바뀐 것은 없습니다. 나중에 다시 시도해 주세요.'],
  FatalErrorDescription2: ['Click Finish to exit.', '[마침]을 누르면 끝납니다.'],
  FilesInUseTitle: ['Files in Use', '사용 중인 파일', HEAD],
  FilesInUseDescription: ['Some files that need to be updated are in use.', '바꿔야 할 파일이 사용 중입니다.'],
  FilesInUseText: ['Close these applications and click Retry, or click Exit to stop.', '아래 프로그램을 닫고 [다시 시도]를 누르거나, 그만두려면 [끝내기]를 누르세요.'],
  FilesInUseExit: ['E&xit', '끝내기(&X)'],
  MsiRMFilesInUseTitle: ['Files in Use', '사용 중인 파일', HEAD],
  MsiRMFilesInUseDescription: ['Some files that need to be updated are in use.', '바꿔야 할 파일이 사용 중입니다.'],
  MsiRMFilesInUseText: ['The following applications are using files that need to be updated.', '아래 프로그램이 바꿔야 할 파일을 사용하고 있습니다.'],
  MsiRMFilesInUseUseRM: ['&Close the applications and try to restart them.', '프로그램을 닫고 다시 시작합니다(&C).'],
  MsiRMFilesInUseDontUseRM: ['&Do not close them. A restart will be needed.', '닫지 않습니다. 컴퓨터를 다시 시작해야 합니다(&D).'],
  OutOfDiskDlgTitle: ['Out of Disk Space', '디스크 공간 부족', HEAD],
  OutOfDiskDlgDescription: ['There is not enough disk space.', '설치할 공간이 부족합니다.'],
  OutOfDiskDlgText: ['The highlighted drives do not have enough space. Free up some space or choose another drive.', '강조된 드라이브에 공간이 부족합니다. 공간을 비우거나 다른 드라이브를 고르세요.'],
  DiskCostDlgTitle: ['Disk Space Requirements', '필요한 디스크 공간', HEAD],
  DiskCostDlgDescription: ['The disk space required for the installation.', '설치에 필요한 디스크 공간입니다.'],
  DiskCostDlgText: ['Highlighted drives do not have enough space.', '강조된 드라이브는 공간이 부족합니다.'],
};
// WixUI에 없는, 아래 화면에서 직접 쓰는 문구
const OWN = {
  Title: ['Logling Setup', 'Logling 설치'],
  FinishTitle: ['Logling setup is complete', 'Logling 설치를 마쳤습니다'],
  FinishDescription: ['Click Finish to exit.', '[마침]을 누르면 끝납니다.'],
  Connect: ['Connect to &Claude Code now', '지금 Claude Code에 연결(&C)'],
  ConnectNote: ['Shows your usage and activity in the widget. Adds hooks, a status line and a mod to the Claude Code settings; your current settings are backed up.', '위젯에 사용량과 작업 상태를 표시합니다. Claude Code 설정에 훅, 상태줄, mod를 추가하며 기존 설정은 백업합니다.'],
  Gpu: ['Use &hardware acceleration', '하드웨어 가속 사용(&H)'],
  Run: ['&Run Logling', 'Logling 실행(&R)'],
};
const TITLES = ['Browse', 'Cancel', 'DiskCost', 'FilesInUse', 'InstallDir', 'InstallScope', 'InvalidDir', 'MaintenanceType', 'MaintenanceWelcome',
  'MsiRMFilesInUse', 'OutOfDisk', 'OutOfRbDisk', 'Prepare', 'Progress', 'Resume', 'VerifyReady', 'WaitForCosting', 'Welcome']
  .map((n) => (n.endsWith('InUse') ? `${n}_Title` : `${n}Dlg_Title`)).concat('ExitDialog_Title', 'FatalError_Title', 'UserExit_Title');
// 진행 상황 이름은 속성을 쓸 수 없어 언어를 바꿀 수 없다. 비워 두고 진행 막대만 보여준다.
const ACTIONS = `InstallValidate InstallFiles FileCost CostInitialize CostFinalize CreateShortcuts PublishComponents PublishFeatures PublishProduct
  AppSearch CreateFolders FindRelatedProducts LaunchConditions MigrateFeatureStates ProcessComponents RegisterProduct RegisterUser RemoveExistingProducts
  RemoveFiles RemoveFolders RemoveRegistryValues RemoveShortcuts UnpublishComponents UnpublishFeatures UnpublishProduct WriteRegistryValues
  RegisterExtensionInfo RegisterProgIdInfo UnregisterExtensionInfo UnregisterProgIdInfo GenerateScript Rollback RollbackCleanup`.split(/\s+/);

const xml = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
// 속성 값의 [ ]는 다른 속성을 뜻하므로 글자 그대로 나오게 한다.
const literal = (s) => s.replace(/[[\]]/g, (c) => `[\\${c}]`);
const ALL = Object.entries({ ...TEXT, ...OWN });

// 문자 집합 949(한국어)에는 영어도 들어 있다. 지정하지 않으면 WixUI 기본값(1252)이 쓰여 한글을 담지 못한다.
function localization() {
  const strings = [
    ...Object.entries(TEXT).map(([id, [, , font]]) => [id, `${font ? `{\\${font}}` : ''}[T_${id}]`]),
    ...TITLES.map((id) => [id, '[T_Title]']),
    ...ACTIONS.map((id) => [`ProgressText${id}`, '…']),
    ['ProgressDlgStatusLabel', '…'],
    // 언어를 고르기 전에 잠깐 나오는 화면
    ['PrepareDlgTitle', '{\\WixUI_Font_Bigger}Logling'],
    ['PrepareDlgDescription', '…'],
  ];
  return `<?xml version="1.0" encoding="utf-8"?>
<WixLocalization Culture="en-us" Codepage="949" xmlns="http://wixtoolset.org/schemas/v4/wxl">
${strings.map(([id, value]) => `  <String Id="${id}">${xml(value)}</String>`).join('\n')}
</WixLocalization>
`;
}

function dialogs() {
  let order = 0;
  const choose = ['en', 'ko'].flatMap((lang, i) => ALL.map(([id, text]) =>
    `<Publish Property="T_${id}" Value="${xml(literal(text[i]))}" Order="${++order}">LOGLINGLANG = "${lang}"</Publish>`));
  // 업데이트는 언어 화면을 건너뛰므로 여기서 채운다. 영어는 기본값이라 한국어만 있으면 된다. 1001(언어 화면)과 1200 사이가 비어 있다.
  const korean = ALL.map(([id, [, ko]], i) => ({ id, ko, at: 1010 + i }));
  if (korean.at(-1).at >= 1200) throw new Error('문구가 많아 msi 순서 번호가 모자랍니다');
  const banner = `<Control Id="Banner" Type="Bitmap" X="0" Y="0" Width="370" Height="44" TabSkip="no" Text="!(loc.ProgressDlgBannerBitmap)"/>
        <Control Id="BannerLine" Type="Line" X="0" Y="44" Width="370" Height="0"/>
        <Control Id="BottomLine" Type="Line" X="0" Y="234" Width="370" Height="0"/>`;
  return `
    ${ALL.map(([id, [en]]) => `<Property Id="T_${id}" Value="${xml(en)}"/>`).join('\n    ')}
    <Property Id="LOGLINGLANG" Value="en"/>
    <Property Id="LOGLINGCONNECT" Value="1"/>
    <Property Id="LOGLINGGPU" Value="1"/>
    <Property Id="LOGLINGRUN" Value="1"/>
    <SetProperty Id="LOGLINGLANG" Value="ko" Sequence="ui" Before="CostFinalize">UserLanguageID = 1042 AND NOT LOGLINGUPDATE</SetProperty>
    ${korean.map(({ id, ko }) => `<CustomAction Id="Ko_${id}" Property="T_${id}" Value="${xml(literal(ko))}"/>`).join('\n    ')}
    <UI>
      <Dialog Id="LanguageDlg" Width="370" Height="270" Title="Logling">
        <Control Id="Language" Type="RadioButtonGroup" X="40" Y="80" Width="290" Height="50" Property="LOGLINGLANG">
          <RadioButtonGroup Property="LOGLINGLANG">
            <RadioButton Value="ko" X="0" Y="0" Width="290" Height="18" Text="한국어"/>
            <RadioButton Value="en" X="0" Y="24" Width="290" Height="18" Text="English"/>
          </RadioButtonGroup>
        </Control>
        <Control Id="Next" Type="PushButton" X="236" Y="243" Width="56" Height="17" Default="yes" Text="OK">
          ${choose.join('\n          ')}
          <Publish Event="EndDialog" Value="Return" Order="${order + 1}">1</Publish>
        </Control>
        <Control Id="Cancel" Type="PushButton" X="304" Y="243" Width="56" Height="17" Cancel="yes" Text="!(loc.WixUICancel)">
          <Publish Event="SpawnDialog" Value="CancelDlg">1</Publish>
        </Control>
        ${banner}
        <Control Id="Title" Type="Text" X="15" Y="15" Width="300" Height="15" Transparent="yes" NoPrefix="yes" Text="{\\WixUI_Font_Title}언어 선택 / Choose your language"/>
      </Dialog>

      <Dialog Id="FinishDlg" Width="370" Height="270" Title="[T_Title]">
        <Control Id="Finish" Type="PushButton" X="304" Y="243" Width="56" Height="17" Default="yes" Cancel="yes" Text="!(loc.WixUIFinish)">
          <Publish Event="DoAction" Value="runAfterFinish" Order="1">LOGLINGRUN = "1" AND NOT Installed</Publish>
          <Publish Event="EndDialog" Value="Return" Order="2">1</Publish>
        </Control>
        <Control Id="Run" Type="CheckBox" X="25" Y="70" Width="320" Height="17" Hidden="yes" Property="LOGLINGRUN" CheckBoxValue="1" Text="[T_Run]">
          <Condition Action="show">NOT Installed</Condition>
        </Control>
        <Control Id="Gpu" Type="CheckBox" X="25" Y="94" Width="320" Height="17" Hidden="yes" Property="LOGLINGGPU" CheckBoxValue="1" Text="[T_Gpu]">
          <Condition Action="show">NOT Installed</Condition>
          <Condition Action="enable">LOGLINGRUN = "1"</Condition>
          <Condition Action="disable">NOT (LOGLINGRUN = "1")</Condition>
        </Control>
        <Control Id="Connect" Type="CheckBox" X="25" Y="118" Width="320" Height="17" Hidden="yes" Property="LOGLINGCONNECT" CheckBoxValue="1" Text="[T_Connect]">
          <Condition Action="show">NOT Installed AND NOT LOGLINGLINKED</Condition>
          <Condition Action="enable">LOGLINGRUN = "1"</Condition>
          <Condition Action="disable">NOT (LOGLINGRUN = "1")</Condition>
        </Control>
        ${banner}
        <Control Id="Title" Type="Text" X="15" Y="15" Width="300" Height="15" Transparent="yes" NoPrefix="yes" Text="{\\WixUI_Font_Title}[T_FinishTitle]"/>
        <Control Id="ConnectNote" Type="Text" X="38" Y="138" Width="305" Height="45" Hidden="yes" NoPrefix="yes" Text="[T_ConnectNote]">
          <Condition Action="show">NOT Installed AND NOT LOGLINGLINKED</Condition>
        </Control>
        <Control Id="Description" Type="Text" X="25" Y="205" Width="320" Height="15" NoPrefix="yes" Text="[T_FinishDescription]"/>
      </Dialog>

      <InstallUISequence>
        <Show Dialog="LanguageDlg" After="CostFinalize">NOT Preselected AND NOT LOGLINGUPDATE</Show>
        ${korean.map(({ id, at }) => `<Custom Action="Ko_${id}" Sequence="${at}">LOGLINGUPDATE AND LOGLINGLANG = "ko"</Custom>`).join('\n        ')}
        <Show Dialog="WelcomeDlg" Before="ProgressDlg">NOT Installed AND NOT LOGLINGUPDATE</Show>
        <Show Dialog="FinishDlg" OnExit="success"/>
        <Show Dialog="ExitDialog" Before="ExecuteAction">0</Show>
      </InstallUISequence>
    </UI>
`;
}

module.exports = async (file) => {
  let project = fs.readFileSync(file, 'utf8');
  const replace = (from, to) => {
    if (project.split(from).length !== 2) throw new Error(`msi 템플릿이 바뀌었습니다: ${from}`);
    project = project.replace(from, () => to);
  };
  // 앱이 이 답을 읽는다 (main.js의 installer).
  replace('ExeCommand=""', 'ExeCommand="--language=[LOGLINGLANG] --connect=[LOGLINGCONNECT] --gpu=[LOGLINGGPU]"');
  replace('A newer version of "[ProductName]" is already installed.', 'A newer version of [ProductName] is already installed. / 더 새로운 버전이 이미 설치되어 있습니다.');
  replace('Windows 7 and above is required', 'Windows 7 or later is required. / Windows 7 이상이 필요합니다.');
  replace('<UIRef Id="WixUI_InstallDir"/>', `<UIRef Id="WixUI_InstallDir"/>${dialogs()}`);
  fs.writeFileSync(file, project);
  fs.writeFileSync(path.join(path.dirname(file), 'logling.wxl'), localization());
};
module.exports.TEXT = { ...TEXT, ...OWN };
