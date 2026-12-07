<script lang="ts">
  import ClearableInput from "../../src/components/ClearableInput.svelte";
  import { sanitizePasswordInput } from "../../src/lib/input-validation";
  let accountPassword = "original";
  let masterPassword = "";
</script>
<label>账号密码<ClearableInput bind:value={accountPassword} type="password" ariaLabel="账号密码" maxlength={1024} transformValue={sanitizePasswordInput} validateAccountPassword={true} /></label>
<output id="account-value">{JSON.stringify(accountPassword)}</output>
<label>主密码<ClearableInput bind:value={masterPassword} type="password" ariaLabel="主密码" maxlength={1024} /></label>
<output id="master-value">{JSON.stringify(masterPassword)}</output>
