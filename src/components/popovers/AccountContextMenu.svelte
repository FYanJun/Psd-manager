<script lang="ts">
  // 账号右键菜单，提供改密、复制、编辑和删除入口。
  import MenuItem from "../MenuItem.svelte";

  export let selectedAccountLabel: string;
  export let selectedAccountHasPassword: boolean;
  export let openPasswordDialog: () => void;
  export let copySelectedAccountInfo: () => void;
  export let openEditAccountDialog: () => void;
  export let requestDeleteSelectedAccount: () => void;
</script>

<div class="context-menu-title">
  <strong>{selectedAccountLabel}</strong>
</div>
<MenuItem icon="key" label="更新密码" onSelect={() => openPasswordDialog()} />
<MenuItem
  icon="copy"
  label="复制账号密码"
  disabled={!selectedAccountHasPassword}
  tooltip={selectedAccountHasPassword ? "复制账号密码" : "该账号未设置密码"}
  onSelect={() => copySelectedAccountInfo()}
/>
<MenuItem icon="pencil" label="编辑账号" onSelect={() => openEditAccountDialog()} />
<div class="menu-separator"></div>
<MenuItem icon="trash" label="删除账号" danger onSelect={() => requestDeleteSelectedAccount()} />
