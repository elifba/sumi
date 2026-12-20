-- Load this file once and pass each trusted workspace to the returned function.
vim.filetype.add({ extension = { svgx = "svgx" } })
vim.treesitter.language.register("tsx", "svgx")
local namespace = vim.api.nvim_create_namespace("svgx")

return function(root)
	root = vim.fs.normalize(root)
	local modules = root .. "/.local/var/js/node_modules"
	if not vim.uv.fs_stat(modules) then
		modules = root .. "/node_modules"
	end
	local tools = modules .. "/@roktas/sumi/cli/tools.js"
	if not vim.uv.fs_stat(tools) then
		tools = root .. "/.local/var/js/build/cli/tools.js"
	end
	vim.api.nvim_create_autocmd("FileType", {
		pattern = "svgx",
		callback = function(event)
			local buf = event.buf
			local path = vim.api.nvim_buf_get_name(buf)
			if not vim.startswith(path, root .. "/") then
				return
			end
			vim.bo[buf].expandtab = true
			vim.bo[buf].shiftwidth = 2
			vim.bo[buf].softtabstop = 2
			vim.bo[buf].commentstring = "// %s"
			local ok, parser = pcall(vim.treesitter.get_parser, buf, "tsx")
			if ok and parser then
				-- A final JSX element after an initializer can look like a comparison to the TSX grammar.
				local function highlight()
					if not parser.set_included_regions then
						return
					end
					parser:set_included_regions({ {} })
					local tree = parser:parse(true)[1]
					if not tree or not tree:root():has_error() then
						return
					end
					local lines = vim.api.nvim_buf_get_lines(buf, 0, -1, false)
					for i = #lines, 2, -1 do
						if lines[i]:match("^<[%a>]") then
							parser:set_included_regions({ { { 0, 0, i - 1, 0 } }, { { i - 1, 0, #lines, 0 } } })
							local trees = parser:parse(true)
							if
								trees[1]
								and trees[2]
								and not trees[1]:root():has_error()
								and not trees[2]:root():has_error()
							then
								return
							end
							parser:set_included_regions({ {} })
							return
						end
					end
				end
				highlight()
				vim.api.nvim_create_autocmd("BufWritePost", { buffer = buf, callback = highlight })
				vim.treesitter.start(buf, "tsx")
			else
				vim.bo[buf].syntax = "typescriptreact"
			end
			local tsc = modules .. "/typescript/bin/tsc"
			if vim.fn.executable(tsc) == 1 then
				vim.lsp.start({
					name = "svgx",
					cmd = { tsc, "--lsp", "--stdio" },
					root_dir = root,
					init_options = { runExternalCode = true },
					get_language_id = function()
						return "typescriptreact"
					end,
					on_attach = function(client)
						client.server_capabilities.documentFormattingProvider = false
					end,
				}, { bufnr = buf })
			end
			local function invoke(action, callback)
				local text = table.concat(vim.api.nvim_buf_get_lines(buf, 0, -1, false), "\n") .. "\n"
				return vim.system(
					{ "node", tools, action, "--stdin", path },
					{ text = true, cwd = root, stdin = text },
					callback
				)
			end
			local function format()
				local result = invoke("format"):wait(5000)
				if result.code ~= 0 then
					return vim.notify(result.stderr, vim.log.levels.ERROR)
				end
				local lines = vim.split(result.stdout:gsub("\n$", ""), "\n")
				if not vim.deep_equal(lines, vim.api.nvim_buf_get_lines(buf, 0, -1, false)) then
					local view = vim.fn.winsaveview()
					vim.api.nvim_buf_set_lines(buf, 0, -1, false, lines)
					vim.fn.winrestview(view)
				end
			end
			local function lint()
				local tick = vim.api.nvim_buf_get_changedtick(buf)
				invoke(
					"lint",
					vim.schedule_wrap(function(output)
						if not vim.api.nvim_buf_is_valid(buf) or tick ~= vim.api.nvim_buf_get_changedtick(buf) then
							return
						end
						local items = {}
						for line in output.stdout:gmatch("[^\n]+") do
							local row, col, message, level = line:match("^.-:(%d+):(%d+): (.*) %[(%w+)/")
							if row then
								table.insert(items, {
									lnum = tonumber(row) - 1,
									col = tonumber(col) - 1,
									severity = level == "Error" and vim.diagnostic.severity.ERROR
										or vim.diagnostic.severity.WARN,
									source = "oxlint",
									message = message,
								})
							end
						end
						vim.diagnostic.set(namespace, buf, items)
						if output.code ~= 0 and #items == 0 then
							vim.notify(output.stderr, vim.log.levels.WARN)
						end
					end)
				)
			end
			vim.api.nvim_buf_create_user_command(buf, "SvgxFormat", format, {})
			vim.api.nvim_buf_create_user_command(buf, "SvgxLint", lint, {})
			vim.keymap.set("n", "<leader>cf", format, { buffer = buf, desc = "Format SVGX" })
			vim.api.nvim_create_autocmd("BufWritePre", {
				buffer = buf,
				callback = function()
					if
						vim.b[buf].autoformat == true or (vim.b[buf].autoformat == nil and vim.g.autoformat ~= false)
					then
						format()
					end
				end,
			})
			vim.api.nvim_create_autocmd("BufWritePost", { buffer = buf, callback = lint })
			lint()
		end,
	})
end
